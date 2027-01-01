// @vitest-environment node
/** 打包脚本：没变的不重做，做不成的沿用上一份，错得太多整次放弃 */
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { STATIONS } from '../../scripts/clientMap.mjs';
import { buildPack, ROCKS } from '../../scripts/map-models/build.mjs';

interface Index {
  client: string;
  hulls: Record<string, { high: string; mid: string; source: string; reach?: number }>;
  looks: Record<string, { hull: string; parts: Record<string, string> }>;
  balls: Record<string, { kind: string }>;
  stations: { source: string; looks: Record<string, number> };
}

const triangle = (size: number) => ({
  position: Float32Array.of(0, 0, 0, size, 0, 0, 0, size, 0),
  normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
  tangent: Float32Array.of(1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1),
  uv: new Float32Array(6),
  indices: Uint32Array.of(0, 1, 2),
  areas: [{ start: 0, count: 1 }],
});

let out: string;
let files: Record<string, { file: string; packed: number }>;
let reads: string[];
let broken: Set<string>;
let client: string;
const logs: string[] = [];

beforeEach(async () => {
  out = await mkdtemp(path.join(tmpdir(), 'map-models-test-'));
  [reads, broken, client] = [[], new Set(), '1'];
  files = { [STATIONS.path.toLowerCase()]: { file: 'st/1', packed: 9 } };
  for (const hull of ['gate', 'own', 'usual', 'rock', 'box']) {
    files[`res:/${hull}.gr2`] = { file: `${hull}/1`, packed: 9 };
    files[`res:/${hull}.black`] = { file: `${hull}/look1`, packed: 9 };
  }
  files['res:/planet.black'] = { file: 'planet/1', packed: 9 };
});
afterEach(() => rm(out, { recursive: true, force: true }));

const graphic = (graphicID: number, sofHullName: string) => ({
  graphicID,
  sofHullName,
  sofFactionName: 'f',
});
const tables = {
  types: [
    { typeID: 1, graphicID: 100 },
    { typeID: 2, graphicID: 200 },
  ],
  graphics: [
    graphic(100, 'gate'),
    graphic(200, 'usual'),
    graphic(201, 'own'),
    graphic(400, 'box'),
    graphic(401, 'banner'),
    ...ROCKS.map((id) => graphic(id, 'rock')),
    { graphicID: 300, graphicFile: 'res:/planet.red' },
  ],
  graphicMaterialSets: [],
  mapStargates: [{ stargateID: 50, typeID: 1 }],
  npcStations: [
    { stationID: 60, typeID: 2 },
    { stationID: 61, typeID: 2 },
  ],
  mapPlanets: [{ attributes: { shaderPreset: 300 } }],
  mapMoons: [],
  mapStars: [],
};

const decoders = {
  decodeLevels: (body: Uint8Array) => ({
    levels: [Infinity, 100].map((lod) => ({
      lod,
      triangles: 1,
      read: () => triangle(body[0]! + Math.min(lod, 200)),
    })),
  }),
  decodeBlack: () => ({}),
  parseStationLooks: () => new Map([[61, 201]]),
  createAssembler: (seen: { read(name: string): Promise<unknown> }) => ({
    hull: async (hull: string) => ({
      geometryResFilePath: hull === 'banner' ? '' : `res:\\${hull}.gr2`,
    }),
    outline: async ({ hull }: { hull: string }) => {
      await seen.read(`res:/${hull}.black`);
      const still = { flares: [], meshes: [], beams: [], traffic: [] };
      return {
        recipe: { areas: [], lights: hull === 'gate' ? [{ bone: 1 }] : [] },
        hull: {},
        trees: [],
        stillOf: async () => still,
      };
    },
  }),
};

const run = (generator = 'g1', dungeons: number[] = []) =>
  buildPack({
    resources: {
      build: async () => client,
      entry: async (name) => {
        const found = files[name.toLowerCase()];
        return found && { ...found, size: 1 };
      },
      read: async (name) => {
        const key = name.toLowerCase();
        reads.push(key);
        if (broken.has(key)) throw new Error(`cannot read ${key}`);
        return Uint8Array.of(files[key]!.file.length);
      },
    },
    tables: async () => tables,
    dungeons,
    out,
    generator,
    log: (line) => logs.push(line),
    decoders,
  });
const index = async () => JSON.parse(await readFile(path.join(out, 'index.json'), 'utf8')) as Index;

it('只写和物品类型不同的空间站；同一个客户端第二次什么都不读', async () => {
  // 天体的配方不在这里测
  delete files['res:/planet.black'];
  expect(await run()).toBe('packed');
  const first = await index();
  expect(first.stations.looks).toEqual({ 61: 201 });
  expect(Object.keys(first.looks).map(Number)).toEqual([100, 200, 201, ...ROCKS]);
  expect(first.hulls.rock!.high).toBe(first.hulls.rock!.mid);
  expect(first.hulls.gate!.source).toBe('gate/1');
  expect(Object.values(first.looks).map(({ parts }) => Object.keys(parts))).toEqual([
    ['lights'],
    ...Array(6).fill([]),
  ]);
  reads = [];
  expect(await run()).toBe('unchanged');
  expect(reads).toEqual([]);
});

it('客户端更新后只重做改过的；脚本改过就全部重做', async () => {
  delete files['res:/planet.black'];
  await run();
  const first = await index();
  client = '2';
  files['res:/gate.gr2'] = { file: 'gate/longer', packed: 9 };
  files['res:/own.black'] = { file: 'own/look2', packed: 9 };
  reads = [];
  expect(await run()).toBe('packed');
  expect(reads.sort()).toEqual(['res:/gate.gr2', 'res:/own.black']);
  const second = await index();
  expect(second.client).toBe('2');
  expect(second.hulls.gate!.high).not.toBe(first.hulls.gate!.high);
  expect(second.hulls.own).toEqual(first.hulls.own);
  // 上一份用着的文件还留着，开着的页面还能取
  expect(await readdir(path.join(out, 'files'))).toContain(first.hulls.gate!.high);

  reads = [];
  expect(await run('g2')).toBe('packed');
  const unused = ['res:/box.gr2', 'res:/box.black'];
  expect(new Set([...reads, ...unused])).toEqual(new Set(Object.keys(files)));
});

it('副本的摆放物另写一份清单；要的没变就不重做，没有模型的不算失败', async () => {
  delete files['res:/planet.black'];
  const dungeons = async () =>
    JSON.parse(await readFile(path.join(out, 'dungeons.json'), 'utf8')) as Index;
  expect(await run('g1', [401, 400, 200, 400])).toBe('packed');
  const main = await index();
  // 地图已经有的不重复写
  expect(main.looks[400]).toBeUndefined();
  expect(Object.keys(main.hulls)).not.toContain('box');
  const own = await dungeons();
  expect(Object.keys(own.looks)).toEqual(['400']);
  expect(Object.keys(own.hulls)).toEqual(['box']);
  expect(own.hulls.box!.reach).toBeGreaterThan(0);
  reads = [];
  expect(await run('g1', [200, 400, 401])).toBe('unchanged');
  expect(reads).toEqual([]);
  // 少要一个：那份清单跟着变，别的不重做
  expect(await run('g1', [200])).toBe('packed');
  expect(Object.keys((await dungeons()).looks)).toEqual([]);
  expect(reads).toEqual([]);
});

it('太大的换低精度的，还太大就不打包，也不算失败', async () => {
  delete files['res:/planet.black'];
  files['res:/gate.gr2']!.packed = 51_000_000;
  files['res:/gate_lowdetail.gr2'] = { file: 'gate/low', packed: 9 };
  files['res:/own.gr2']!.packed = 51_000_000;
  // 跨学科研究协会的空间站：低精度的那份只有最粗的一级，不能用
  files['res:/usual.gr2']!.packed = 44_000_000;
  files['res:/usual_lowdetail.gr2'] = { file: 'usual/low', packed: 36_400_000 };
  await run();
  const { hulls, looks } = await index();
  expect(hulls.gate!.source).toBe('gate/low');
  expect(hulls.usual!.source).toBe('usual/1');
  expect(hulls.own).toBeUndefined();
  expect(looks[201]).toBeUndefined();
  expect(await run()).toBe('unchanged');
});

it('做不成的沿用上一份，下次再试；错得太多整次放弃，原来的不动', async () => {
  delete files['res:/planet.black'];
  await run();
  const first = await index();
  client = '2';
  files['res:/gate.gr2'] = { file: 'gate/new', packed: 9 };
  broken.add('res:/gate.gr2');
  expect(await run()).toBe('packed');
  expect((await index()).hulls.gate).toEqual(first.hulls.gate);
  broken.clear();
  expect(await run()).toBe('packed');
  expect((await index()).hulls.gate!.source).toBe('gate/new');

  const before = await readFile(path.join(out, 'index.json'), 'utf8');
  client = '3';
  for (const hull of ['gate', 'own', 'usual', 'rock']) {
    files[`res:/${hull}.black`] = { file: `${hull}/look3`, packed: 9 };
    broken.add(`res:/${hull}.black`);
  }
  await expect(run()).rejects.toThrow('only 0 of 7 models worked');
  expect(await readFile(path.join(out, 'index.json'), 'utf8')).toBe(before);
});
