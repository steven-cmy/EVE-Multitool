// @vitest-environment node
import { expect, it, vi } from 'vitest';
import {
  createWormholeSkiesCollector,
  readViews,
  shrinkView,
  VIEW_SIZE,
  viewSets,
} from '../../scripts/wormholeSkies.mjs';
import { unpackBlocks } from '@/shared/image/blocks';

const collect = () => {
  const collector = createWormholeSkiesCollector();
  const graphics: [number, string][] = [
    [1, 'res:/dx9/scene/universe/a01_cube.red'],
    [2, 'res:/dx9/scene/universe/c10_cube.red'],
    [3, 'res:/dx9/Scene/Wormholes/wormhole_class_01.red'],
    [4, 'res:/dx9/Scene/Wormholes/wormhole_class_00.red'],
    [5, 'res:/dx9/scene/universe/y01_cube.red'],
  ];
  for (const [graphicID, graphicFile] of graphics) collector.addGraphic({ graphicID, graphicFile });
  const regions: [number, string, number, number?][] = [
    [11000033, 'K-R00033', 4, 1],
    [11000001, 'A-R00001', 3, 1],
    [11000031, 'G-R00031', 4, 12],
    [10000070, 'Pochven', 1, 25],
    [10000067, 'Genesis', 1, 7],
    [10000003, 'Vale of the Silent', 2, 9],
    [10000004, 'UUA-F4', 2],
    [10001000, 'Yasna Zakh', 5],
  ];
  for (const [regionID, en, nebulaID, wormholeClassID] of regions)
    collector.addRegion({ regionID, name: { en }, nebulaID, wormholeClassID });
  return collector.finish([
    [1, '', '', 10000067, 0.45],
    [2, '', '', 10000067, 0.2],
    [3, '', '', 10000003, -0.4],
    [4, '', '', 10000070, -1],
    [5, '', '', 10000004, -1],
    [6, '', '', 10001000, -1],
  ]);
};

it('等级用编号最小的星域；测试用的星域和扎尔扎克不列，波赫文是单独的去向', () => {
  const skies = collect();
  expect(skies).toEqual({
    classes: { 1: 'wormhole_class_01', 12: 'wormhole_class_00' },
    regions: [
      [10000003, { en: 'Vale of the Silent' }, 'c10', ['null']],
      [10000067, { en: 'Genesis' }, 'a01', ['high', 'low']],
      [10000070, { en: 'Pochven' }, 'a01', ['pochven']],
    ],
  });
  expect(viewSets(skies)).toEqual({
    space: new Set(['wormhole_class_01', 'wormhole_class_00']),
    empire: new Set(['a01']),
    null: new Set(['c10']),
  });
});

/** 每一级都是同一种颜色块的 DXT5 */
const dds = (block: number[], levels = 3) => {
  const header = Buffer.alloc(128);
  header.writeUInt32LE(1024, 12);
  header.writeUInt32LE(1024, 16);
  header.write('DXT5', 84, 'latin1');
  let blocks = 0;
  for (let level = 0; level < levels; level++) blocks += (256 >> level) ** 2;
  const one = Buffer.from([255, 255, 0, 0, 0, 0, 0, 0, ...block]);
  return Buffer.concat([header, Buffer.alloc(blocks * 16, one)]);
};

it('缩小后按 BC1 解开，颜色和原来按 BC3 解的一样', () => {
  // 第一种颜色的数值更小、更大、相等三种情况
  for (const block of [
    [0x1f, 0x00, 0x00, 0xf8, 0xe4, 0x1b, 0x00, 0xff],
    [0x00, 0xf8, 0x1f, 0x00, 0xe4, 0x1b, 0x00, 0xff],
    [0x10, 0x42, 0x10, 0x42, 0xe4, 0xff, 0x00, 0xff],
  ]) {
    const small = shrinkView(dds(block));
    expect(small).toHaveLength((VIEW_SIZE / 4) ** 2 * 8);
    const got = unpackBlocks(small, 'bc1', 4, 4, 1);
    const bc3 = Uint8Array.from([255, 255, 0, 0, 0, 0, 0, 0, ...block]);
    const want = unpackBlocks(bc3, 'bc3', 4, 4, 1);
    got.forEach((value, i) => expect(Math.abs(value - want[i]!)).toBeLessThanOrEqual(1));
  }
});

it('格式不对或者不完整就报错', () => {
  expect(() => shrinkView(Buffer.alloc(200))).toThrow('not a 1024 DXT5');
  expect(() => shrinkView(dds([0, 0, 0, 0, 0, 0, 0, 0], 2))).toThrow('cut short');
});

it('文件没变的沿用上一份，不下载', async () => {
  const read = vi.fn(async () => dds([0, 0, 0, 0, 0, 0, 0, 0]));
  const client = { fileOf: (path: string) => `file:${path}`, read };
  const old = 'file:res:/dx9/scene/universe/lowquality/wormhole_a01.dds';
  const views = await readViews(client, collect(), { a01: [old, 'old'], c10: ['changed', 'old'] });
  expect(views.empire).toEqual({ a01: [old, 'old'] });
  expect(views.null.c10![1]).not.toBe('old');
  expect(Object.keys(views.space)).toEqual(['wormhole_class_00', 'wormhole_class_01']);
  expect(read).toHaveBeenCalledTimes(3);
});
