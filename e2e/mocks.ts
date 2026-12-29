import type { Page, Route } from '@playwright/test';

/**
 * 流程测试用的固定数据：不碰任何真实服务，只给页面喂几条够用的 SDE 记录和市场订单。
 * 路由要在 `page.goto` 之前登记；后登记的先生效，所以比 fixtures.ts 里的全部拦截优先。
 */
const STAMP = '2000-01-01T00:00:00.000Z';
const JITA_STATION = 60003760;

export const TYPES = {
  tritanium: { typeID: 34, groupID: 18, marketGroupID: 1857, name: { en: 'Tritanium', zh: '三钛合金' } },
  rifter: { typeID: 587, groupID: 25, marketGroupID: 61, name: { en: 'Rifter', zh: '裂谷级' } },
} as const;

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** types-search 索引：名称到物品编号的查询靠它 */
export async function mockSdeIndex(page: Page) {
  await page.route('**/sde/types-search.json', (route) =>
    json(route, {
      release: 'fixture',
      generatedAt: STAMP,
      types: Object.values(TYPES).map((t) => [t.typeID, t.name.en, t.name.zh, t.groupID, t.marketGroupID, {}, 0.01, 0]),
    }),
  );
}

/** 线上 SDE（sde.evetech.net）：按需返回物品、组记录，整表一律给空表 */
export async function mockSdeRecords(page: Page) {
  await page.route('https://sde.evetech.net/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const record = /\/(types|groups|categories|marketGroups)\/(\d+)\.json$/.exec(path);
    if (record) {
      const id = Number(record[2]);
      if (record[1] === 'types') {
        const type = Object.values(TYPES).find((t) => t.typeID === id);
        return type ? json(route, { ...type, published: true, volume: 0.01 }) : json(route, {}, 404);
      }
      if (record[1] === 'groups') {
        return json(route, { groupID: id, categoryID: id === 25 ? 6 : 4, name: { en: `Group ${id}` }, published: true });
      }
      // 物品页会跳到它所在的市场分组，分组记录取不到就显示“未找到”
      if (record[1] === 'marketGroups') {
        return json(route, { marketGroupID: id, hasTypes: true, name: { en: `Market group ${id}` } });
      }
      return json(route, {}, 404);
    }
    if (path.endsWith('.jsonl')) return route.fulfill({ status: 200, contentType: 'application/jsonl', body: '' });
    return json(route, {}, 404);
  });
}

/** ESI 的区域订单：Jita 4-4 里有一档卖单和一档买单 */
export async function mockMarketOrders(page: Page, prices = { sell: 5.5, buy: 5 }) {
  await page.route('https://esi.evetech.net/**', (route) => {
    const url = new URL(route.request().url());
    const orders = /\/markets\/\d+\/orders/.exec(url.pathname);
    if (!orders) return json(route, [], 200);
    const typeId = Number(url.searchParams.get('type_id') ?? 0);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'x-pages': '1' },
      body: JSON.stringify([
        { order_id: 1, is_buy_order: false, price: prices.sell, volume_remain: 1_000_000, location_id: JITA_STATION, type_id: typeId, system_id: 30000142, range: 'station', issued: STAMP, duration: 90, min_volume: 1, volume_total: 1_000_000 },
        { order_id: 2, is_buy_order: true, price: prices.buy, volume_remain: 1_000_000, location_id: JITA_STATION, type_id: typeId, system_id: 30000142, range: 'station', issued: STAMP, duration: 90, min_volume: 1, volume_total: 1_000_000 },
      ]),
    });
  });
}

/** 战报用的固定击杀：Jita，三封，甲方联盟 11 击杀乙方联盟 22 的船；时间取"一小时内"，落在 zKill 的近期查询范围里 */
export function fixtureKills(now = Date.now()) {
  const kill = (id: number, minutesAgo: number) => ({
    killmail_id: id,
    killmail_time: new Date(now - minutesAgo * 60_000).toISOString(),
    solar_system_id: 30000142,
    victim: {
      character_id: 9000 + id,
      corporation_id: 2200,
      alliance_id: 22,
      ship_type_id: 587,
      damage_taken: 500,
      position: { x: 0, y: 0, z: 0 },
    },
    attackers: [
      { character_id: 8000 + id, corporation_id: 1100, alliance_id: 11, ship_type_id: 588, damage_done: 500, final_blow: true },
    ],
    zkb: { hash: `hash${id}`, totalValue: 12_000_000, points: 5, npc: false, solo: false, awox: false, labels: [] },
  });
  return [kill(101, 30), kill(102, 28), kill(103, 26)];
}

/** zKillboard：按击杀编号查回第一封，其余查询（星系、时间窗）回全部三封 */
export async function mockZkill(page: Page) {
  const kills = fixtureKills();
  await page.route('https://zkillboard.com/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = /\/killID\//.test(path) ? [kills[0]] : /\/page\/\d+\//.test(path) ? [] : kills;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'cache-control': 'max-age=60' }, body: JSON.stringify(body) });
  });
}

/** ESI 的名称解析：战报里两个联盟的名字 */
export async function mockEntityNames(page: Page) {
  const names: Record<number, string> = { 11: 'Alpha Alliance', 22: 'Beta Alliance' };
  await page.route('https://esi.evetech.net/**/universe/names*', (route) => {
    const ids = (route.request().postDataJSON() ?? []) as number[];
    const body = ids.filter((id) => names[id]).map((id) => ({ id, name: names[id], category: 'alliance' }));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

/** 星图：Jita 和 Perimeter 两个星系，中间一道星门 */
export async function mockMap(page: Page) {
  const index = { release: 'fixture', generatedAt: STAMP };
  const files: Record<string, object> = {
    'systems-search.json': {
      systems: [
        [30000142, 'Jita', '吉他', 10000002, 0.9, {}],
        [30000144, 'Perimeter', '皮尔米特', 10000002, 0.9, {}],
      ],
    },
    'system-positions.json': {
      positions: [
        [30000142, -13642, 6422, 12417],
        [30000144, -15143, 6862, 11012],
      ],
    },
    'system-positions-2d.json': {
      positions: [
        [30000142, -4560, 18893],
        [30000144, -5212, 18458],
      ],
    },
    'gates.json': { edges: [[30000142, 30000144]] },
    'map-universe.json': {
      systems: [
        [30000142, 20000020, 500001],
        [30000144, 20000020, 500001],
      ],
      constellations: [[20000020, 10000002, { en: 'Kimotoro' }]],
      regions: [[10000002, { en: 'The Forge' }]],
      factions: [],
      jumpShips: [],
      jumpRangeBonus: 0,
    },
  };
  for (const [name, content] of Object.entries(files)) {
    await page.route(`**/sde/${name}`, (route) => json(route, { ...index, ...content }));
  }
  const records: Record<string, object> = {
    'mapSolarSystems/30000142': {
      solarSystemID: 30000142,
      name: { en: 'Jita' },
      regionID: 10000002,
      constellationID: 20000020,
      securityStatus: 0.9,
      starID: 40009076,
      stargateIDs: [50001248],
    },
    'mapSolarSystems/30000144': { solarSystemID: 30000144, name: { en: 'Perimeter' }, regionID: 10000002 },
    'mapStars/40009076': { starID: 40009076, typeID: 3796, radius: 1e8, statistics: { temperature: 5800 } },
    'mapStargates/50001248': {
      stargateID: 50001248,
      typeID: 29624,
      position: { x: 5e11, y: 0, z: -5e11 },
      destination: { solarSystemID: 30000144, stargateID: 50001249 },
    },
  };
  await page.route('https://sde.evetech.net/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const found = Object.entries(records).find(([key]) => path.endsWith(`/${key}.json`));
    return found ? json(route, found[1]) : route.fallback();
  });
}
