import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  getBlueprint,
  getBlueprintByProduct,
  getEngineeringBonuses,
  getRigBonuses,
  getSkillBonus,
  searchSystems,
  getSystemRow,
  systemRowName,
} from '../industry';
import type { SdeBlueprint } from '../types';

const BLUEPRINTS: SdeBlueprint[] = [
  {
    blueprintTypeID: 691,
    maxProductionLimit: 30,
    activities: {
      manufacturing: {
        time: 6000,
        materials: [
          { quantity: 32000, typeID: 34 },
          { quantity: 6000, typeID: 35 },
        ],
        products: [{ quantity: 1, typeID: 587 }],
        skills: [{ level: 1, typeID: 3380 }],
      },
      invention: {
        time: 63900,
        products: [
          { probability: 0.3, quantity: 1, typeID: 11372 },
          { probability: 0.3, quantity: 1, typeID: 11401 },
        ],
      },
    },
  },
  {
    blueprintTypeID: 692,
    activities: {
      manufacturing: {
        time: 7200,
        products: [{ quantity: 2, typeID: 588 }],
      },
    },
  },
  {
    blueprintTypeID: 693,
    activities: {
      manufacturing: {
        time: 7200,
        products: [{ quantity: 1, typeID: 588 }],
      },
    },
  },
];

const SYSTEMS = [
  [30000142, 'Jita', '吉他', 10000002, 0.945913, { ja: 'ジタ', ko: '지타' }],
  [30002187, 'Amarr', '艾玛', 10000043, 0.9],
  [30002659, 'Dodixie', '多迪谢', 10000032, 0.8],
];

const DOGMA: Record<number, { typeID: number; dogmaAttributes: { attributeID: number; value: number }[] }> = {
  35825: {
    typeID: 35825,
    dogmaAttributes: [
      { attributeID: 2600, value: 0.99 },
      { attributeID: 2601, value: 0.97 },
      { attributeID: 2602, value: 0.85 },
    ],
  },
  43920: {
    typeID: 43920,
    dogmaAttributes: [
      { attributeID: 2594, value: -2 },
      { attributeID: 2593, value: 0 },
      { attributeID: 2595, value: 0 },
      { attributeID: 2355, value: 1 },
      { attributeID: 2356, value: 1.9 },
      { attributeID: 2357, value: 2.1 },
    ],
  },
  3380: { typeID: 3380, dogmaAttributes: [{ attributeID: 440, value: -4 }] },
};

const installFetch = () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);

    if (url.endsWith('blueprints.jsonl')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
        text: async () => BLUEPRINTS.map((row) => JSON.stringify(row)).join('\n'),
      };
    }
    if (url.endsWith('systems-search.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ release: 'test', generatedAt: 'x', systems: SYSTEMS }),
        text: async () => '',
      };
    }
    const record = /typeDogma\/(\d+)\.json$/.exec(url);
    if (record) {
      const id = Number(record[1]);
      const body = DOGMA[id];
      return {
        ok: Boolean(body),
        status: body ? 200 : 404,
        json: async () => body,
        text: async () => (body ? JSON.stringify(body) : ''),
      };
    }
    const blueprint = /blueprints\/(\d+)\.json$/.exec(url);
    if (blueprint) {
      const id = Number(blueprint[1]);
      const body = BLUEPRINTS.find((row) => row.blueprintTypeID === id);
      return {
        ok: Boolean(body),
        status: body ? 200 : 404,
        json: async () => body,
        text: async () => (body ? JSON.stringify(body) : ''),
      };
    }

    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  });

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

beforeEach(() => {
  setActivePinia(createPinia());
  vi.unstubAllGlobals();
  installFetch();
});

describe('getBlueprintByProduct', () => {
  it('裂谷级（587）的制造蓝图是 691', async () => {
    expect(await getBlueprintByProduct(587, 'manufacturing')).toEqual([
      { blueprintTypeID: 691, activity: 'manufacturing' },
    ]);
  });

  it('一个产物有多个蓝图时全部返回，并按 ID 升序', async () => {
    const refs = await getBlueprintByProduct(588, 'manufacturing');
    expect(refs.length).toBe(2);
    expect(refs.map((ref) => ref.blueprintTypeID)).toEqual([692, 693]);
  });

  it('按活动区分：制造和发明互不影响', async () => {
    expect(await getBlueprintByProduct(11372, 'invention')).toEqual([
      { blueprintTypeID: 691, activity: 'invention' },
    ]);
    expect(await getBlueprintByProduct(11372, 'manufacturing')).toEqual([]);
  });

  it('找不到产物时返回空数组', async () => {
    expect(await getBlueprintByProduct(999999999, 'manufacturing')).toEqual([]);
  });
});

describe('getBlueprint', () => {
  it('按 blueprintTypeID 读取单条蓝图', async () => {
    const blueprint = await getBlueprint(691);
    expect(blueprint?.activities.manufacturing?.products).toEqual([{ quantity: 1, typeID: 587 }]);
  });

  it('不存在的蓝图返回 undefined', async () => {
    expect(await getBlueprint(999999999)).toBeUndefined();
  });
});

describe('searchSystems', () => {
  it('中文名精确匹配', async () => {
    const rows = await searchSystems('吉他');
    expect(rows[0]?.[0]).toBe(30000142);
    expect(rows[0]?.[2]).toBe('吉他');
  });

  it('英文名不区分大小写', async () => {
    const rows = await searchSystems('JITA');
    expect(rows[0]?.[0]).toBe(30000142);
  });

  it('其它语言的名称也能搜到', async () => {
    expect((await searchSystems('ジタ'))[0]?.[0]).toBe(30000142);
    expect((await searchSystems('지타'))[0]?.[0]).toBe(30000142);
  });

  it('按语言取名称，缺失时回退英文', async () => {
    const jita = (await getSystemRow(30000142))!;
    expect(systemRowName(jita, 'ja')).toBe('ジタ');
    expect(systemRowName(jita, 'zh')).toBe('吉他');
    expect(systemRowName(jita, 'de')).toBe('Jita');
    expect(systemRowName((await getSystemRow(30002187))!, 'ko')).toBe('Amarr');
  });

  it('纯数字按星系 ID 优先', async () => {
    const rows = await searchSystems('30002187');
    expect(rows[0]?.[0]).toBe(30002187);
  });

  it('片段匹配中文名', async () => {
    const rows = await searchSystems('艾');
    expect(rows.some((row) => row[0] === 30002187)).toBe(true);
  });

  it('空查询返回空数组，且不请求索引', async () => {
    const fetchMock = installFetch();
    expect(await searchSystems('')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('工业加成（来自 SDE 属性）', () => {
  it('工程建筑 35825：材料 0.99 / 费用 0.97 / 时间 0.85', async () => {
    expect(await getEngineeringBonuses(35825)).toEqual({
      material: 0.99,
      cost: 0.97,
      time: 0.85,
    });
  });

  it('NPC 空间站没有这些属性时全部是 1', async () => {
    expect(await getEngineeringBonuses(35825)).not.toEqual({ material: 1, cost: 1, time: 1 });
    expect(await getEngineeringBonuses(60003760)).toEqual({ material: 1, cost: 1, time: 1 });
  });

  it('改装件 43920：材料 -2%，安全等级系数 1 / 1.9 / 2.1', async () => {
    expect(await getRigBonuses(43920)).toEqual({
      materialPercent: -2,
      timePercent: 0,
      costPercent: 0,
      hiSec: 1,
      lowSec: 1.9,
      nullSec: 2.1,
    });
  });

  it('技能 Industry（3380）每级 -4%', async () => {
    expect(await getSkillBonus(3380, 440)).toBe(-4);
  });

  it('缺少属性时返回 0 / 默认值', async () => {
    expect(await getSkillBonus(3380, 9999)).toBe(0);
    expect(await getRigBonuses(35825)).toMatchObject({ materialPercent: 0, hiSec: 1 });
  });
});
