import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initEngineFromBytes, loadEftAnyLanguage } from '../engine/esf';
import { normalizeEft } from '../importDetect';
import { parseEft } from '../eft';

const root = process.cwd();
const dist = join(root, 'node_modules/@eveshipfit/sde/dist');

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(
      readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm')),
    ),
    new Uint8Array(readFileSync(join(dist, 'sde.dat'))),
  );
});

describe('非英文与带空行的 EFT', () => {
  const getNames = vi.fn(async () => new Uint8Array(readFileSync(join(dist, 'names.dat'))));

  it('英文不下载名称表，中文下载一次后能导入', async () => {
    await loadEftAnyLanguage('[Rifter, a]\n\nDamage Control II\n', getNames);
    expect(getNames).not.toHaveBeenCalled();
    const fit = await loadEftAnyLanguage('[裂谷级, a]\n\n损伤控制 II\n', getNames);
    expect(fit.ship.type_id).toBe(587);
    expect(fit.items).toHaveLength(1);
    await loadEftAnyLanguage('[裂谷级, b]\n\n损伤控制 II\n', getNames);
    expect(getNames).toHaveBeenCalledTimes(1);
  });

  it('开头的空行不影响识别', async () => {
    const text = '\n  \n[Rifter, a]\n\nDamage Control II\n';
    expect(parseEft(text).fitName).toBe('a');
    await expect(loadEftAnyLanguage(normalizeEft(text), getNames)).resolves.toBeTruthy();
  });
});
