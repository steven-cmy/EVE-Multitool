// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** 镜像里只放 Dockerfile COPY 的文件：生成脚本 import 的相邻文件一个都不能漏 */
describe('SDE 索引生成镜像', () => {
  it('Dockerfile 复制了 build-sde-index.mjs 导入的所有相邻脚本', () => {
    const dockerfile = read('deploy/docker/sde-index/Dockerfile');
    const copied = new Set(
      [...dockerfile.matchAll(/scripts\/([\w.-]+\.mjs)/g)].map((match) => match[1]),
    );
    const queue = ['build-sde-index.mjs'];
    const seen = new Set<string>();
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) {
        continue;
      }
      seen.add(file);
      expect(copied.has(file), `${file} 没有 COPY 进镜像`).toBe(true);
      for (const [, json] of read(`scripts/${file}`).matchAll(/new URL\('\.\.\/([^']+\.json)'/g)) {
        expect(dockerfile, `${json} 没有 COPY 进镜像`).toContain(json);
      }
      for (const match of read(`scripts/${file}`).matchAll(/from '\.\/([\w.-]+\.mjs)'/g)) {
        queue.push(match[1]!);
      }
    }
    expect(seen.has('sdeRigs.mjs')).toBe(true);
  });
});
