import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const scriptsDir = resolve(process.cwd(), 'scripts');
const entry = join(scriptsDir, 'build-sde-index.mjs');

const localImports = (file: string): string[] => {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(/from\s+['"](\.\/[^'"]+\.mjs)['"]/g)].map((match) =>
    relative(scriptsDir, resolve(dirname(file), match[1]!)),
  );
};

const reachable = (): string[] => {
  const seen = new Set<string>();
  const visit = (file: string) => {
    const local = relative(scriptsDir, file);
    if (seen.has(local)) return;
    seen.add(local);
    for (const imported of localImports(file)) visit(join(scriptsDir, imported));
  };
  visit(entry);
  return [...seen].sort();
};

describe('NAS sde-index 镜像脚本', () => {
  it('build-sde-index.mjs 导入的本地脚本都复制进镜像', () => {
    const dockerfile = readFileSync(
      resolve(process.cwd(), 'deploy/nas/sde-index/Dockerfile'),
      'utf8',
    );
    const copy = /^COPY\s+(.+?)\s+\.\/scripts\/\s*$/m.exec(dockerfile);
    expect(copy, 'Dockerfile must COPY scripts into /app/scripts').toBeTruthy();
    const copied = new Set(
      copy![1]!
        .split(/\s+/)
        .filter((file) => file.startsWith('scripts/'))
        .map((file) => file.slice('scripts/'.length)),
    );
    const missing = reachable().filter((file) => !copied.has(file));
    expect(missing).toEqual([]);
  });
});
