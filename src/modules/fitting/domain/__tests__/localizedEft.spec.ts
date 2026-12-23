import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initEngineFromBytes, loadEftAnyLanguage, loadEftLenient } from '../engine/esf';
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

  it('认不出的物品跳过并列出来，其它语言写的空槽位不算', async () => {
    const { fit, skipped } = await loadEftLenient(
      '[Rifter, a]\nDamage Control II\n[空的低槽]\nNo Such Module, Hail S\n\n200mm AutoCannon II, No Such Ammo\n\nNo Such Cargo x5\nHail S x9\n',
      getNames,
    );
    expect(skipped).toEqual(['No Such Module', 'No Such Ammo', 'No Such Cargo']);
    expect(fit.items.map((item) => [item.slot.type, item.charge])).toEqual([
      ['low', undefined],
      ['high', undefined],
      ['cargo', undefined],
    ]);
  });

  it('舰船认不出时仍然报错', async () => {
    await expect(loadEftLenient('[No Such Ship, a]\nDamage Control II\n', getNames)).rejects.toThrow(
      /unknown/i,
    );
  });
});
