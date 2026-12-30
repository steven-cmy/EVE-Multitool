// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  generatorFiles,
  generatorHash,
  generatorOutdated,
  writeGeneratorStamp,
} from '../../scripts/sdeGenerator.mjs';

/** 生成脚本改过后，public/sde 要能认出自己过期了 */
describe('SDE 索引的生成脚本哈希', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'sde-generator-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('包含生成脚本和它导入的相邻脚本', () => {
    const names = generatorFiles().map((file) => path.basename(file));
    expect(names).toEqual(
      expect.arrayContaining(['build-sde-index.mjs', 'sdeRigs.mjs', 'spawns.json']),
    );
  });

  it('没有记录或记录不一致算过期', () => {
    expect(generatorOutdated(dir)).toBe(true);
    writeGeneratorStamp(dir, 'old');
    expect(generatorOutdated(dir)).toBe(true);
    writeGeneratorStamp(dir, generatorHash());
    expect(generatorOutdated(dir)).toBe(false);
  });

  it('内容变化改变哈希，换行符不影响', () => {
    const file = path.join(dir, 'a.mjs');
    const hashOf = (text: string) => {
      writeFileSync(file, text);
      return generatorHash([file]);
    };
    const base = hashOf('a\nb\n');
    expect(hashOf('a\r\nb\r\n')).toBe(base);
    expect(hashOf('a\nc\n')).not.toBe(base);
  });
});
