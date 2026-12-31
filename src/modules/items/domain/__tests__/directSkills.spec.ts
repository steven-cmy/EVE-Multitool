import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isBackendOnline } from '@/core/backend';
import { pricesCapability, setMarketSource } from '@/core/capabilities/prices';
import type { SdeType } from '@/core/sde';
import { directPrice, isDirectSkill } from '../directSkills';
import { hasSource } from '../sources';

vi.mock('@/core/backend', async (original) => ({
  ...(await original<object>()),
  backendSettled: async () => {},
  isBackendOnline: vi.fn(() => true),
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<object>()),
  getGroup: async (id: number) => ({ groupID: id, categoryID: id }),
}));
vi.mock('@/core/sde/relations', async (original) => ({
  ...(await original<object>()),
  getTypeTabFlags: async () => ({ npcTraded: true }),
}));

describe('能不能直接购买', () => {
  const skill = { typeID: 12487, published: true };

  it('已发布的技能，并且 NPC 在卖', () => {
    expect(isDirectSkill(skill, 16, true)).toBe(true);
    expect(isDirectSkill(skill, 16, false)).toBe(false);
    expect(isDirectSkill(skill, 7, true)).toBe(false);
    expect(isDirectSkill(skill, undefined, true)).toBe(false);
    expect(isDirectSkill({ ...skill, published: false }, 16, true)).toBe(false);
  });

  it('例外表两个方向都管用，但不会把别的物品算进来', () => {
    const listed = new Set([skill.typeID]);
    const none = new Set<number>();
    expect(isDirectSkill(skill, 16, false, { add: listed, remove: none })).toBe(true);
    expect(isDirectSkill(skill, 16, true, { add: none, remove: listed })).toBe(false);
    expect(isDirectSkill(skill, 7, false, { add: listed, remove: none })).toBe(false);
  });
});

describe('和 NPC 出售共用卖单', () => {
  let nextID = 1;
  const type = (groupID: number) => ({ typeID: nextID++, groupID, published: true }) as SdeType;
  const both = (of: SdeType) => Promise.all([hasSource('direct', of), hasSource('npc', of)]);
  const universe = vi.fn();
  const reply = (...durations: number[]) => ({
    orders: durations.map((duration) => ({ is_buy_order: false, price: 1, duration })),
    oldestFetchedAt: 1,
  });
  beforeEach(() => {
    universe.mockReset();
    vi.mocked(isBackendOnline).mockReturnValue(true);
    setMarketSource({ getUniverseOrders: universe } as never);
  });
  afterEach(() => pricesCapability.use('esi'));

  it('两块只发一次请求', async () => {
    universe.mockResolvedValue(reply(365));
    expect(await both(type(16))).toEqual([true, true]);
    expect(await both(type(7))).toEqual([false, true]);
    expect(universe).toHaveBeenCalledTimes(2);
  });

  it('只有玩家在卖的技能不算', async () => {
    universe.mockResolvedValue(reply(90));
    expect(await both(type(16))).toEqual([false, false]);
  });

  it('取不到卖单时不显示远程购买，也不多发请求；没有后端时不请求', async () => {
    universe.mockRejectedValue(new Error('HTTP 503'));
    expect(await both(type(16))).toEqual([false, true]);
    expect(universe).toHaveBeenCalledTimes(1);
    vi.mocked(isBackendOnline).mockReturnValue(false);
    expect(await both(type(16))).toEqual([false, false]);
    expect(universe).toHaveBeenCalledTimes(1);
  });
});

it('直接购买比 NPC 卖价贵三成', () => {
  expect([35_000, 550_000_000].map(directPrice)).toEqual([45_500, 715_000_000]);
});
