// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 架构测试：检查目录之间的依赖方向。
 * 现有违规记在 architecture.baseline.json 里，只许减少，不许新增；
 * 清掉一条后要同步从基线里删掉（否则本测试会提示基线过期）。
 * 重新生成基线：UPDATE_ARCH_BASELINE=1 npx vitest run src/__tests__/architecture.spec.ts
 */
const srcRoot = fileURLToPath(new URL('../', import.meta.url));
const baselineFile = fileURLToPath(new URL('./architecture.baseline.json', import.meta.url));

interface Rule {
  id: string;
  /** 受检查的目录（相对 src） */
  from: string;
  /** 不允许被引用的目录（相对 src） */
  forbid: string[];
  /** 规则的理由，失败时给出 */
  why: string;
}

/** 底层不得反向引用上层。目录整理推进时在这里追加规则。 */
const rules: Rule[] = [
  {
    id: 'core-no-upward',
    from: 'core',
    forbid: ['tools', 'stores', 'views', 'components', 'composables', 'router'],
    why: 'core 是最底层，不能依赖工具、状态仓库或界面',
  },
  {
    id: 'tools-no-ui',
    from: 'tools',
    forbid: ['views', 'components', 'router'],
    why: '工具里的纯计算不能依赖页面和组件',
  },
];

const toPosix = (p: string) => p.split('\\').join('/');

const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue;
      walk(full, out);
    } else if (/\.(ts|vue)$/.test(name) && !/\.(spec|test)\.ts$/.test(name) && !name.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
};

const importRe =
  /(?:import|export)\s+(?:type\s+)?(?:[^'"()]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

const specifiers = (text: string): string[] => {
  const out: string[] = [];
  for (const m of text.matchAll(importRe)) out.push((m[1] ?? m[2])!);
  return out;
};

const resolveSpec = (file: string, spec: string): string | undefined => {
  let base: string;
  if (spec.startsWith('@/')) base = join(srcRoot, spec.slice(2));
  else if (spec.startsWith('.')) base = resolve(dirname(file), spec);
  else return undefined;
  const rel = toPosix(relative(srcRoot, base));
  return rel.startsWith('..') ? undefined : rel;
};

const collect = (): string[] => {
  const violations = new Set<string>();
  for (const file of walk(srcRoot)) {
    const rel = toPosix(relative(srcRoot, file));
    const text = readFileSync(file, 'utf8');
    for (const spec of specifiers(text)) {
      const target = resolveSpec(file, spec);
      if (!target) continue;
      for (const rule of rules) {
        if (rel !== rule.from && !rel.startsWith(`${rule.from}/`)) continue;
        if (rule.forbid.some((f) => target === f || target.startsWith(`${f}/`))) {
          violations.add(`${rule.id}: ${rel} -> ${target}`);
        }
      }
    }
  }
  return [...violations].sort();
};

describe('目录依赖方向', () => {
  const current = collect();

  if (process.env.UPDATE_ARCH_BASELINE) {
    writeFileSync(baselineFile, `${JSON.stringify(current, null, 2)}\n`);
  }
  const baseline: string[] = existsSync(baselineFile)
    ? JSON.parse(readFileSync(baselineFile, 'utf8'))
    : [];

  it('没有新增违规', () => {
    const fresh = current.filter((v) => !baseline.includes(v));
    const hint = rules.map((r) => `${r.id}：${r.why}`).join('；');
    expect(fresh, `新增了不允许的反向引用（${hint}）`).toEqual([]);
  });

  it('基线没有过期（已清掉的违规要从基线里删掉）', () => {
    const stale = baseline.filter((v) => !current.includes(v));
    expect(stale).toEqual([]);
  });
});
