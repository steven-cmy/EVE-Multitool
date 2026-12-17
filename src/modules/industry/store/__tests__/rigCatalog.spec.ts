import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { getRigBonuses, getRigFitInfo } from '@/core/sde/industry';
import { MANUFACTURING_RIG_GROUP_IDS, combineRigs, type RigProduct } from '@/modules/industry/domain/rigs';
import { buildRigRows, MANUFACTURING_RIG_GROUPS } from '../../../../../scripts/sdeRigs.mjs';
import dogma from '../../../../../fixtures/sde-rigs/typeDogma.json';

/** 三个改装件：M（制造材料）、L（单船型）、XL（全舰船），分属不同的组 */
const RIGS = [
  { typeID: 37146, groupID: 1826, size: 2 },
  { typeID: 37166, groupID: 1855, size: 3 },
  { typeID: 37180, groupID: 1868, size: 4 },
];

const NAMES = Object.fromEntries(RIGS.map((rig) => [rig.typeID, { en: `Rig ${rig.typeID}`, zh: `改装件${rig.typeID}` }]));

type DogmaRecord = (typeof dogma)[number];
const dogmaOf = (typeID: number): DogmaRecord => dogma.find((record) => record.typeID === typeID)!;

const attributesOf = (record: DogmaRecord) =>
  new Map(record.dogmaAttributes.map((entry) => [entry.attributeID, entry.value] as const));

const builtRows = () =>
  buildRigRows(
    RIGS.map((rig) => [rig.typeID, '', '', rig.groupID, 0, NAMES[rig.typeID]]),
    new Map(RIGS.map((rig) => [rig.typeID, attributesOf(dogmaOf(rig.typeID))])),
  );

let requests: string[] = [];

const installFetch = (rigsFile: unknown | 'html' | 'missing') => {
  requests = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith('sde/rigs.json')) {
        if (rigsFile === 'missing') return { ok: false, status: 404, headers: new Headers(), json: async () => ({}) };
        if (rigsFile === 'html') {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'text/html' }),
            json: async () => {
              throw new Error('not json');
            },
          };
        }
        return { ok: true, status: 200, headers: new Headers(), json: async () => rigsFile };
      }
      const record = /typeDogma\/(\d+)\.json$/.exec(url);
      if (record) {
        const body = dogma.find((entry) => entry.typeID === Number(record[1]));
        return { ok: Boolean(body), status: body ? 200 : 404, headers: new Headers(), json: async () => body };
      }
      return { ok: false, status: 404, headers: new Headers(), json: async () => ({}) };
    }),
  );
};

const fileOf = () => ({ release: 'test', generatedAt: 'x', rigs: builtRows() });

beforeEach(() => {
  setActivePinia(createPinia());
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('rigs.json 与 getRigBonuses / getRigFitInfo 一致', () => {
  it('构建脚本的改装件组与运行时的组表相同', () => {
    expect([...MANUFACTURING_RIG_GROUPS].sort((a, b) => a - b)).toEqual(
      [...MANUFACTURING_RIG_GROUP_IDS].sort((a, b) => a - b),
    );
  });

  it('M / L / XL 三个改装件的数值逐项一致', async () => {
    installFetch(fileOf());
    for (const row of builtRows()) {
      const bonus = await getRigBonuses(row.typeID);
      const fit = await getRigFitInfo(row.typeID);
      expect(row).toMatchObject({ ...bonus, ...fit });
      expect(row.size).toBe(RIGS.find((rig) => rig.typeID === row.typeID)!.size);
      expect(row.name).toEqual(NAMES[row.typeID]);
    }
  });

  it('缺少的属性按 getRigBonuses 的默认值补（加成 0，安全倍数 1）', () => {
    const [row] = buildRigRows([[1, '', '', 1826, 0, { en: 'x' }]], new Map([[1, new Map()]]));
    expect(row).toMatchObject({
      materialPercent: 0,
      timePercent: 0,
      costPercent: 0,
      hiSec: 1,
      lowSec: 1,
      nullSec: 1,
      size: 0,
      calibration: 0,
    });
  });
});

describe('loadManufacturingRigCatalog', () => {
  it('只读 rigs.json 一次，不请求任何 SDE 记录', async () => {
    installFetch(fileOf());
    const { loadManufacturingRigCatalog } = await import('../rigCatalog');
    const [first, second] = await Promise.all([loadManufacturingRigCatalog(), loadManufacturingRigCatalog()]);
    expect(first).toBe(second);
    expect([...first.keys()].sort()).toEqual(RIGS.map((rig) => rig.typeID).sort());
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatch(/sde\/rigs\.json$/);
  });

  it('文件缺失（或返回的是 HTML）时报错并提示 npm run sde:index，失败不缓存', async () => {
    const { loadManufacturingRigCatalog } = await import('../rigCatalog');
    installFetch('missing');
    await expect(loadManufacturingRigCatalog()).rejects.toThrow(/npm run sde:index/);
    installFetch('html');
    await expect(loadManufacturingRigCatalog()).rejects.toThrow(/npm run sde:index/);
    installFetch(fileOf());
    await expect(loadManufacturingRigCatalog()).resolves.toHaveProperty('size', 3);
  });
});

describe('设施读取改装件', () => {
  const PRODUCTS: RigProduct[] = [
    { categoryID: 6, groupID: 26, metaGroupID: 1 }, // 基础中型舰船
    { categoryID: 6, groupID: 27, metaGroupID: 1 }, // 基础大型舰船
    { categoryID: 7, groupID: 53, metaGroupID: 1 }, // 装备
  ];

  it('三个产物的改装件系数与逐个读 SDE 时完全一致，且不再请求改装件记录', async () => {
    installFetch(fileOf());
    const { loadFacility } = await import('../planFacility');
    const loaded = await loadFacility(
      {
        id: 'f',
        name: 'f',
        structure: 'sotiyo',
        systemID: 30000142,
        rigs: RIGS.map((rig) => rig.typeID),
        taxByActivity: {},
      },
      'manufacturing',
    );

    // 以前的做法：每个改装件读一次类型（取 groupID）和 dogma
    const before = await Promise.all(
      RIGS.map(async (rig) => ({ typeID: rig.typeID, groupID: rig.groupID, ...(await getRigBonuses(rig.typeID)) })),
    );
    expect(loaded.manufacturingRigs).toEqual(before);
    for (const product of PRODUCTS) {
      for (const security of ['hi', 'low', 'null'] as const) {
        expect(combineRigs(loaded.manufacturingRigs, product, security)).toEqual(
          combineRigs(before, product, security),
        );
      }
    }
  });

  it('首次读取：改装件只请求一份 rigs.json，没有按改装件的 typeDogma / types 请求', async () => {
    installFetch(fileOf());
    const { loadFacility } = await import('../planFacility');
    await loadFacility(
      { id: 'g', name: 'g', structure: 'sotiyo', systemID: 30000142, rigs: RIGS.map((rig) => rig.typeID), taxByActivity: {} },
      'manufacturing',
    );
    const rigRecords = requests.filter((url) => RIGS.some((rig) => url.includes(`/${rig.typeID}.json`)));
    expect(rigRecords).toEqual([]);
    expect(requests.filter((url) => url.endsWith('sde/rigs.json'))).toHaveLength(1);
  });
});
