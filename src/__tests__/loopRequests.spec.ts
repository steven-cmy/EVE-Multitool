// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseSfc } from '@vue/compiler-sfc';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * 静态检查：模块代码里，循环（for / while / map / forEach 等回调）里不许逐个请求 SDE 或市场数据。
 *
 * 规则：批量估值永远是「前端先收集 id，去重，调批量接口，每批 ≤ 1000」，不在循环里一个一个请求。
 * 受检的调用：getMarketOrders、getMarketStats、getType、getTypeDogma、getBlueprint（函数调用或方法调用）。
 *
 * 在循环里确实需要这样调用的，登记到 loopRequests.whitelist.json（文件 + 调用名 + 必填的理由）。
 * 新增条目要写清楚为什么这里不能批量（例如：循环次数由界面上的固定几个槽位决定）。
 * 清掉某处违规后，也要把对应条目删掉（本测试会报“白名单里有已不存在的条目”）。
 *
 * 局限：只看语法上直接位于循环体 / 回调里的调用；在循环里调用一个内部再请求的函数，这里看不出来。
 */

const CHECKED = new Set(['getMarketOrders', 'getMarketStats', 'getType', 'getTypeDogma', 'getBlueprint']);
const LOOP_METHODS = new Set([
  'map',
  'forEach',
  'flatMap',
  'filter',
  'reduce',
  'some',
  'every',
  'find',
  'findLast',
  'sort',
]);

const modulesRoot = fileURLToPath(new URL('../modules/', import.meta.url));

interface WhitelistEntry {
  file: string;
  call: string;
  reason: string;
}

const whitelist = JSON.parse(
  readFileSync(fileURLToPath(new URL('./loopRequests.whitelist.json', import.meta.url)), 'utf8'),
) as { entries: WhitelistEntry[] };

const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== '__tests__' && name !== 'node_modules') walk(full, out);
    } else if (/\.(ts|vue)$/.test(name) && !/\.(spec|test|d)\.ts$/.test(name)) {
      out.push(full);
    }
  }
  return out;
};

const scriptOf = (file: string, text: string): string => {
  if (!file.endsWith('.vue')) return text;
  const { descriptor } = parseSfc(text);
  return [descriptor.script?.content, descriptor.scriptSetup?.content].filter(Boolean).join('\n');
};

const calleeName = (call: ts.CallExpression): string | undefined => {
  const expression = call.expression;
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return undefined;
};

const insideLoop = (node: ts.Node): boolean => {
  for (let current = node.parent; current; current = current.parent) {
    if (
      ts.isForStatement(current) ||
      ts.isForOfStatement(current) ||
      ts.isForInStatement(current) ||
      ts.isWhileStatement(current) ||
      ts.isDoStatement(current)
    ) {
      return true;
    }
    if (
      (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) &&
      ts.isCallExpression(current.parent) &&
      current.parent.arguments.includes(current as ts.Expression) &&
      ts.isPropertyAccessExpression(current.parent.expression) &&
      LOOP_METHODS.has(current.parent.expression.name.text)
    ) {
      return true;
    }
  }
  return false;
};

/** 「文件::调用名」去重后的违规集合 */
const findViolations = (): Map<string, number> => {
  const found = new Map<string, number>();
  for (const file of walk(modulesRoot)) {
    const relative = file.slice(modulesRoot.length).split('\\').join('/');
    const source = scriptOf(file, readFileSync(file, 'utf8'));
    if (!source) continue;
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const name = calleeName(node);
        if (name && CHECKED.has(name) && insideLoop(node)) {
          const key = `${relative}::${name}`;
          found.set(key, (found.get(key) ?? 0) + 1);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return found;
};

describe('循环里不逐个请求', () => {
  const found = findViolations();
  const allowed = new Set(whitelist.entries.map((entry) => `${entry.file}::${entry.call}`));

  it('循环里的逐个请求都在白名单里', () => {
    const unlisted = [...found.keys()].filter((key) => !allowed.has(key)).sort();
    expect(
      unlisted,
      '这些调用出现在循环 / map 回调里：改成先收集 id、去重、调批量接口；确实不能批量的，登记到 loopRequests.whitelist.json 并写理由',
    ).toEqual([]);
  });

  it('白名单没有过期条目，每条都有理由', () => {
    const stale = whitelist.entries.filter((entry) => !found.has(`${entry.file}::${entry.call}`));
    expect(stale.map((entry) => `${entry.file}::${entry.call}`)).toEqual([]);
    for (const entry of whitelist.entries) {
      expect(entry.reason.trim().length, `${entry.file}::${entry.call} 缺少理由`).toBeGreaterThan(10);
    }
  });
});
