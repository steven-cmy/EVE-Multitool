// @vitest-environment node
/** 星门的牌子、轮换的海报和牌子上的图 */
import { expect, it } from 'vitest';
import { boardsFile, extrasFile } from '../../scripts/map-models/boards.mjs';
import type { BoardsHead } from '../../scripts/map-models/boards.mjs';
import type { LightsHead } from '../../scripts/map-models/alive.mjs';
import { splitFile } from '../../scripts/map-models/container.mjs';
import { unrollPosters } from '../../scripts/map-models/posters.mjs';
import { packSign } from '../../scripts/map-models/signs.mjs';

const slot = (id: number, ...paths: string[]) => ({
  _id: id,
  _type: 'EveChildProceduralContainer',
  selectionMethod: { parameters: paths.map((resPath) => ({ child: { resPath } })) },
});
const advert = (image: string) => ({
  _id: 1,
  _type: 'EveChildMesh',
  name: 'The_Advertisement',
  mesh: {
    additiveAreas: [
      { effect: { resources: [{ name: 'DiffuseMap1', resourcePath: image }] } },
      { _ref: 1 },
    ],
  },
});

it('海报：位置和图片的顺序不变，编号不串', async () => {
  const files: Record<string, object> = {
    'res:/a.black': advert('Res:/A.dds'),
    'res:/b.black': advert('res:/b.dds'),
    'res:/c.black': advert('res:/c.dds'),
    'res:/d.black': advert('res:/d.dds'),
  };
  const slots = [slot(1, 'res:/A.red', 'res:/b.red'), slot(2, 'res:/c.red', 'res:/d.red')];
  const tree = { objects: [{ name: 'Display', display: false, objects: slots }], controllers: [] };
  const sets = await unrollPosters(tree, async (path) => structuredClone(files[path]));
  expect(sets).toEqual([
    ['res:/a.dds', 'res:/b.dds'],
    ['res:/c.dds', 'res:/d.dds'],
  ]);
  expect(tree.objects[0]!.display).toBe(true);
  const firsts = slots.map(
    (s) =>
      (s as unknown as { objects: (ReturnType<typeof advert> & { _id: number })[] }).objects[0]!,
  );
  const ids = firsts.map(({ _id }) => _id);
  expect(new Set([1, 2, ...ids]).size).toBe(4);
  firsts.forEach(({ _id, mesh }) => expect(mesh.additiveAreas[1]).toEqual({ _ref: _id }));
});

const tools = {
  read: async () => undefined,
  has: async () => true,
  decodeBlack: () => ({}),
  effectMeshOf: () => {
    throw new Error('not used');
  },
  log: () => {},
};
const stillOf = async () => ({ meshes: [] });

it('牌子：两种配方的写法都读，只要星门的，没写的用默认值', async () => {
  const hull = {
    banners: [{ usage: 5, position: [1, 2, 3], boneIndex: 0 }, { usage: 4 }, { usage: 17 }],
    bannerSets: [{ banners: [{ usage: 16, boneIndex: 9 }] }],
  };
  const file = await boardsFile({ hull, trees: [], stillOf, bones: [6] }, tools);
  const { head } = splitFile<BoardsHead>(file!);
  const rest = { rotation: [0, 0, 0, 1], scaling: [1, 1, 1] };
  expect(head.boards).toEqual([
    { usage: 5, position: [1, 2, 3], bone: 6, ...rest },
    { usage: 16, position: [0, 0, 0], ...rest },
  ]);
  expect(await boardsFile({ hull: {}, trees: [], stillOf }, tools)).toBeUndefined();
});

it('光片从最亮的留 200 片；星门只有光雾', async () => {
  const mesh = (kind: string, size: number) => ({
    kind,
    maps: [],
    matrix: [size, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    color: [1, 0, 0, 1],
  });
  const meshes = [
    ...Array.from({ length: 201 }, (_, i) => mesh('layers', i + 1)),
    mesh('haze', 1),
  ] as never[];
  const kindsOf = async (gate: boolean) => {
    const file = await extrasFile({ still: { meshes }, gate }, tools);
    return splitFile<LightsHead>(file!).head.meshes;
  };
  const station = await kindsOf(false);
  expect(station).toHaveLength(201);
  expect([station[0]!.matrix[0], station[199]!.matrix[0]]).toEqual([201, 2]);
  expect((await kindsOf(true)).map(({ kind }) => kind)).toEqual(['haze']);
});

it('图标换成 R、G、B、A，太宽的取小一级；空图换下一个', async () => {
  const dds = new Uint8Array(128 + 1024 * 1 * 4 + 512 * 1 * 4);
  const head = new DataView(dds.buffer);
  for (const [at, value] of [
    [12, 2],
    [16, 1024],
    [88, 32],
    [92, 0xff0000],
  ] as const) {
    head.setUint32(at, value, true);
  }
  const wide = new Uint8Array(128 + 1024 * 2 * 4 + 512 * 4);
  wide.set(dds.subarray(0, 128));
  wide.set([1, 2, 3, 4], 128 + 1024 * 2 * 4);
  const read = async (name: string) =>
    name.endsWith('.dds') ? wide : new Uint8Array(name === 'blank.png' ? 600 : 800);
  const sign = await packSign(['x.dds'], read);
  expect(sign).toMatchObject({ kind: 'raw', width: 512, height: 1 });
  expect([...sign!.body.subarray(0, 4)]).toEqual([3, 2, 1, 4]);
  expect(await packSign(['blank.png', 'logo.png'], read)).toMatchObject({ kind: 'png' });
  expect(await packSign(['blank.png'], read)).toBeUndefined();
});
