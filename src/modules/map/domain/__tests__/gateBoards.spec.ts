import { expect, it } from 'vitest';
import { type BoardData, boardsOf, gateBoards } from '../gateBoards';
import type { SystemBody } from '../systemBodies';

const at = (id: number, security: number, factionID = 0) => ({ id, security, factionID });
const [high, low, nullsec] = [at(1, 0.9, 500001), at(2, 0.4, 500004), at(3, -0.3)];
const quiet = {
  kills: new Map(),
  jumps: new Map(),
  sovereignty: new Map(),
  incursions: new Map(),
  factionWarfare: new Map(),
  sovCampaigns: new Map(),
} as unknown as Required<BoardData>;
const data = (over: object) => ({ ...quiet, ...over }) as BoardData;
const kills = (id: number, ships: number, pods = 0) => ({
  kills: new Map([[id, { ships, pods, npc: 99 }]]),
});
const jumps = (id: number, count: number) => ({ jumps: new Map([[id, count]]) });
const signs = (there: typeof high, here: typeof high, values: BoardData = quiet) =>
  boardsOf(there, here, values).signs;

it('击毁和交通各分三级，击毁算上太空舱', () => {
  const deaths = [4, 5, 19, 20].map((n) => signs(high, high, data(kills(1, n - 1, 1)))[9]);
  expect(deaths).toEqual(['low', 'mid', 'mid', 'high'].map((l) => `stargate_shipdeaths_${l}`));
  const traffic = [19, 20, 299, 300].map((n) => signs(high, high, data(jumps(1, n)))[10]);
  expect(traffic).toEqual(
    ['low', 'average', 'average', 'high'].map((l) => `stargate_trafficlevels_${l}`),
  );
});

it('红色长条：离开高安、击毁很多或交通很多', () => {
  const warned = (...args: Parameters<typeof signs>) => signs(...args)[13] !== undefined;
  expect([19, 20, 299, 300].map((n) => warned(high, high, data(jumps(1, n))))).toEqual([
    false,
    false,
    false,
    true,
  ]);
  expect(warned(low, high)).toBe(true);
  expect(warned(nullsec, nullsec)).toBe(false);
  expect(warned(nullsec, nullsec, data(kills(3, 20)))).toBe(true);
});

it('安全等级按显示的数字', () => {
  const shown = [-0.3, 0.04, 0.45, 1].map((security) => signs(at(9, security), high)[8]);
  expect(shown).toEqual(['0_0', '0_1', '0_5', '1_0'].map((s) => `stargate_systemsecurity_${s}`));
});

it('正在发生的只放前两个；势力战争要失守时用警告的图', () => {
  const war = (contested: string) =>
    data({ factionWarfare: new Map([[2, { owner: 500004, occupier: 500001, contested }]]) });
  expect(signs(low, low, war('contested'))[11]).toBe('stargate_factional_warfare');
  expect(signs(low, low, war('vulnerable'))[11]).toBe('stargate_factional_warfare_warning');
  const all = signs(
    nullsec,
    nullsec,
    data({
      incursions: new Map([[3, {}]]),
      factionWarfare: new Map([[3, { owner: 1, occupier: 500001, contested: 'contested' }]]),
      sovCampaigns: new Map([[3, []]]),
    }),
  );
  expect([all[11], all[12]]).toEqual(['stargate_ongoingincursion', 'stargate_factional_warfare']);
  expect(signs(nullsec, nullsec)[11]).toBe('stargate_systemcontrol_contested');
  expect(signs(nullsec, nullsec, data({ sovCampaigns: new Map([[3, []]]) }))[11]).toBe(
    'stargate_systemcontrol_contested_warning',
  );
});

it('旗子：占领方、联盟、星系自己的势力；有主权联盟时没有竖旗和海报', () => {
  const taken = data({
    factionWarfare: new Map([[2, { owner: 500004, occupier: 500001, contested: 'contested' }]]),
  });
  expect(signs(low, high, taken)).toMatchObject({
    5: 'caldari',
    6: 'res:/texture/sprite/banners/caldari/caldari_banner_base.dds',
    14: 'caldari',
  });
  expect(signs(low, high)[5]).toBe('gallente');
  const owned = boardsOf(
    nullsec,
    nullsec,
    data({ sovereignty: new Map([[3, { allianceID: 99 }]]) }),
  );
  expect(owned.signs[5]).toMatch(/^https:.*alliances\/99\//);
  expect(owned.signs[6]).toBeUndefined();
  expect(owned.posters).toBe(false);
  expect(boardsOf(low, high, quiet).posters).toBe(true);
  // 有标志没有竖旗的势力
  expect(signs(at(4, 1, 500006), high)).toMatchObject({ 5: 'concord' });
  expect(signs(at(4, 1, 500006), high)[6]).toBeUndefined();
});

it('没取到的那块空着，别的照常', async () => {
  const load = Object.fromEntries(
    Object.entries(quiet).map(([name, value]) => [name, async () => value]),
  ) as unknown as Parameters<typeof gateBoards>[3];
  load.kills = load.sovereignty = async () => {
    throw new Error('offline');
  };
  const gate = { id: 50, destination: { systemID: 2 } } as unknown as SystemBody;
  const boards = await gateBoards(high, [gate], new Map([[2, low]]), load);
  const got = boards.get(50)!.signs;
  expect(got[9]).toBeUndefined();
  expect(got[5]).toBeUndefined();
  expect(got[8]).toBe('stargate_systemsecurity_0_4');
  expect(got[10]).toBe('stargate_trafficlevels_low');
});
