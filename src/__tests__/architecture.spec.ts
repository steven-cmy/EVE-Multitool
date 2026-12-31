// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 架构测试：检查目录之间的依赖方向（只看源码，不看测试文件）。
 *
 *   app → modules → shared → core        （只许从左往右依赖）
 *
 * - core 不引用 app、shared、modules；shared 不引用 app、modules。
 * - 模块之间只能通过对方的 `index.ts`（`@/modules/<名字>`）引用，不能深入内部文件；
 *   且只能引用层级更低的模块（见 MODULE_RANK），所以不会出现循环依赖。
 * - app 只能引用模块的清单（`@/modules/<名字>/manifest`）。
 * - 旧目录（api、tools、views、components、stores、composables、router 等）不许再出现源文件。
 *
 * 现有违规记在 architecture.baseline.json 里，只许减少，不许新增；
 * 清掉一条后要同步从基线里删掉。重新生成基线：
 *   UPDATE_ARCH_BASELINE=1 npx vitest run src/__tests__/architecture.spec.ts
 */
const srcRoot = fileURLToPath(new URL('../', import.meta.url));
const baselineFile = fileURLToPath(new URL('./architecture.baseline.json', import.meta.url));

/**
 * 模块层级：靠前的更底层，只能被靠后的模块引用。
 * 新增模块时按它依赖谁来放位置；放不下说明依赖方向不对，先把共用的部分下沉到 shared。
 */
const MODULE_RANK = [
  'character',
  'market',
  'items',
  'industry',
  'appraisal',
  'reprocess',
  'mining',
  'pi',
  'fitting',
  'starbase',
  'rdf',
  'epoch',
  'battle-report',
  'intel',
  'agents',
  'dungeon',
  'map',
  'wormhole',
  'icons',
  'log-analysis',
  'overview',
  'text-editor',
];

const LEGACY_DIRS = ['api', 'tools', 'views', 'components', 'stores', 'composables', 'router', 'i18n', 'settings'];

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

/** 说明符 → 相对 src 的路径（保持原样，不补扩展名）；不是 src 内的路径返回 undefined */
const resolveSpec = (file: string, spec: string): string | undefined => {
  let base: string;
  if (spec.startsWith('@/')) base = join(srcRoot, spec.slice(2));
  else if (spec.startsWith('.')) base = resolve(dirname(file), spec);
  else return undefined;
  const rel = toPosix(relative(srcRoot, base));
  return rel.startsWith('..') ? undefined : rel;
};

interface Area {
  kind: 'app' | 'core' | 'shared' | 'module' | 'other';
  name: string;
}

const areaOf = (rel: string): Area => {
  const [top, second] = rel.split('/');
  if (top === 'app' || top === 'core' || top === 'shared') return { kind: top, name: top };
  if (top === 'modules' && second) return { kind: 'module', name: second.replace(/\.(ts|vue)$/, '') };
  return { kind: 'other', name: top ?? '' };
};

const rankOf = (name: string) => MODULE_RANK.indexOf(name);

const check = (from: string, to: string): string | undefined => {
  const a = areaOf(from);
  const b = areaOf(to);
  if (b.kind === 'other') return undefined; // src 里的其他位置（assets 等）
  if (a.kind === 'core') return b.kind === 'core' ? undefined : 'core 不能引用上层（app / shared / modules）';
  if (a.kind === 'shared') {
    return b.kind === 'core' || b.kind === 'shared' ? undefined : 'shared 不能引用上层（app / modules）';
  }
  if (a.kind === 'app') {
    if (b.kind !== 'module') return undefined;
    return to === `modules/${b.name}/manifest` ? undefined : 'app 只能引用模块的 manifest';
  }
  if (a.kind === 'module') {
    if (b.kind === 'core' || b.kind === 'shared') return undefined;
    if (b.kind === 'app') return '模块不能引用 app';
    if (a.name === b.name) return undefined;
    if (to !== `modules/${b.name}`) return '模块之间只能通过对方的 index.ts 引用';
    if (rankOf(a.name) < 0 || rankOf(b.name) < 0) return '模块没有登记到 MODULE_RANK';
    if (rankOf(b.name) >= rankOf(a.name)) return '只能引用层级更低的模块（见 MODULE_RANK），不许循环依赖';
  }
  return undefined;
};

const collect = (): string[] => {
  const violations = new Set<string>();
  for (const file of walk(srcRoot)) {
    const rel = toPosix(relative(srcRoot, file));
    const top = rel.split('/')[0]!;
    if (LEGACY_DIRS.includes(top)) violations.add(`legacy-dir: ${rel}`);
    const text = readFileSync(file, 'utf8');
    for (const spec of specifiers(text)) {
      const target = resolveSpec(file, spec);
      if (!target) continue;
      const why = check(rel, target);
      if (why) violations.add(`${rel} -> ${target}: ${why}`);
    }
  }
  return [...violations].sort();
};

describe('登录和授权入口', () => {
  it('只在标题栏：其他地方用 useAuth().ensure 或 AuthHint', () => {
    const allowed = [
      'app/router/sso.ts',
      'app/ui/AccountMenu.vue',
      'app/ui/AuthPopdown.vue',
      'shared/ui/SSOLogin.vue',
    ];
    const found = walk(srcRoot)
      .filter((file) => /SSOLogin|['"]sso-login['"]/.test(readFileSync(file, 'utf8')))
      .map((file) => toPosix(relative(srcRoot, file)))
      .sort();
    expect(found).toEqual(allowed);
  });
});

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
    expect(fresh, '新增了不允许的依赖，规则见文件顶部注释').toEqual([]);
  });

  it('基线没有过期（已清掉的违规要从基线里删掉）', () => {
    const stale = baseline.filter((v) => !current.includes(v));
    expect(stale).toEqual([]);
  });

  it('每个模块目录都登记在 MODULE_RANK 里', () => {
    const dirs = readdirSync(join(srcRoot, 'modules'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect([...MODULE_RANK].sort()).toEqual(dirs);
  });
});
