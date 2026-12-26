/**
 * 构建时生成第三方版权和许可声明（只用 Node 内置模块）。
 *
 * - 网页和采集页：`noticesPlugin()` 按实际打进产物的模块收集 npm 包（含 Worker），
 *   连同 LICENSE、NOTICE 一起写进产物目录。
 * - Rust：`node scripts/third-party-notices.mjs cargo --out <文件> [--target <三元组>] <Cargo.toml>…`
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense|copyright|third-party-notices)/i;

/** 模块路径所在的 npm 包目录；不在 node_modules 里（本项目代码、虚拟模块）返回 undefined */
export const npmPackageDir = (moduleId) => {
  const path = moduleId.replaceAll('\\', '/').split('?')[0];
  if (path.startsWith('\0')) return undefined;
  return /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)(?:\/|$)/.exec(path)?.[1];
};

const textsIn = (dir) =>
  readdirSync(dir)
    .filter((name) => LICENSE_FILE.test(name) && statSync(join(dir, name)).isFile())
    .sort()
    .map((name) => readFileSync(join(dir, name), 'utf8').trim());

/** 有的包把移植来的各部分的声明另放在 `format-notices/<名称>/` 里 */
const licenseTexts = (dir) => {
  const more = join(dir, 'format-notices');
  const parts = existsSync(more)
    ? readdirSync(more, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    : [];
  return [dir, ...parts.map(({ name }) => join(more, name))].flatMap(textsIn);
};

export const formatNotices = (title, packages) => {
  const rule = '='.repeat(72);
  const unique = new Map(packages.map((p) => [`${p.name}@${p.version}`, p]));
  const sections = [...unique.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([id, p]) => {
      const head = [id, `License: ${p.license ?? 'see the text below'}`];
      if (p.source) head.push(`Source: ${p.source}`);
      const body = p.texts.length
        ? p.texts.join('\n\n')
        : 'The package ships no license file; the license declared in its manifest applies.';
      return `${rule}\n${head.join('\n')}\n\n${body}`;
    });
  return `${title}\n\n${sections.join('\n\n')}\n`;
};

const npmPackage = (dir) => {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const repository = manifest.repository?.url ?? manifest.repository;
  return {
    name: manifest.name,
    version: manifest.version,
    license: manifest.license?.type ?? manifest.license,
    source: typeof repository === 'string' ? repository : manifest.homepage,
    texts: licenseTexts(dir),
  };
};

/**
 * Vite 插件组。`extraPackages` 是不经打包器、直接复制进产物的包（例如装配数据）。
 * Worker 另走一套插件，要把 `worker()` 放进 `worker.plugins`，两边记到同一份清单里。
 */
export const noticesPlugin = ({ extraPackages = [] } = {}) => {
  const dirs = new Set();
  const collect = (bundle) => {
    for (const chunk of Object.values(bundle)) {
      for (const id of chunk.moduleIds ?? []) {
        const dir = npmPackageDir(id);
        if (dir && existsSync(join(dir, 'package.json'))) dirs.add(dir);
      }
    }
  };
  return {
    worker: () => ({
      name: 'eve-notices-worker',
      generateBundle: (_options, bundle) => collect(bundle),
    }),
    main: () => ({
      name: 'eve-notices',
      apply: 'build',
      generateBundle(_options, bundle) {
        collect(bundle);
        const extra = extraPackages.map((name) => join(ROOT, 'node_modules', name));
        const emit = (fileName, source) => this.emitFile({ type: 'asset', fileName, source });
        emit(
          'third-party-notices.txt',
          formatNotices(
            'Third-party software included in this build of EVE-Multitool.\nSee NOTICE.txt and LICENSE.txt for the project itself.',
            [...dirs, ...extra].map(npmPackage),
          ),
        );
        emit('LICENSE.txt', readFileSync(join(ROOT, 'LICENSE'), 'utf8'));
        emit('NOTICE.txt', readFileSync(join(ROOT, 'NOTICE'), 'utf8'));
      },
    }),
  };
};

/** 一个 Cargo 工程里会进成品的依赖（不含 dev-dependencies 和本仓库里的 crate） */
export const cargoPackages = (metadata) => {
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const seen = new Set();
  const queue = [...metadata.workspace_members];
  while (queue.length) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id).deps) {
      if (dep.dep_kinds.some((kind) => kind.kind !== 'dev')) queue.push(dep.pkg);
    }
  }
  // source 为 null 的是本仓库里的 crate（含 vendor），它们的许可写在 NOTICE 里
  return metadata.packages.filter((pkg) => seen.has(pkg.id) && pkg.source !== null);
};

const cargoCli = (args) => {
  let out;
  let target;
  const manifests = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out') out = args[(i += 1)];
    else if (args[i] === '--target') target = args[(i += 1)];
    else manifests.push(args[i]);
  }
  if (!out || !manifests.length) {
    throw new Error('usage: cargo --out <file> [--target <triple>] <Cargo.toml>...');
  }
  const packages = manifests.flatMap((manifest) => {
    const options = ['metadata', '--format-version', '1', '--locked', '--manifest-path', manifest];
    if (target) options.push('--filter-platform', target);
    const metadata = JSON.parse(execFileSync('cargo', options, { maxBuffer: 1 << 28 }));
    return cargoPackages(metadata).map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license,
      source: pkg.repository ?? `https://crates.io/crates/${pkg.name}/${pkg.version}`,
      texts: licenseTexts(dirname(pkg.manifest_path)),
    }));
  });
  writeFileSync(out, formatNotices('Third-party Rust crates included in this program.', packages));
  const bare = packages.filter((p) => !p.texts.length).map((p) => `${p.name}@${p.version}`);
  console.log(`${packages.length} crates -> ${out}; without a license file: ${bare.join(', ') || 'none'}`);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  if (command !== 'cargo') throw new Error('usage: node scripts/third-party-notices.mjs cargo ...');
  cargoCli(args);
}
