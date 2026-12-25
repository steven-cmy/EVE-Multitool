import { expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import { COLORINGS, groupColor, NO_VALUE_COLOR } from '../coloring';
import { allowsBubbles, insurgencyBySystem, tooOld, type Insurgencies } from '../insurgency';

const row = (systemId: number, stage: number) => ({
  systemId,
  corruption: { stage, percent: stage * 20 },
  suppression: { stage: 0, percent: 0 },
});
const data: Insurgencies = {
  fetchedAt: 100_000,
  campaigns: [
    { factionId: 500010, systems: [row(1, 5), row(2, 3)] },
    { factionId: 500011, systems: [row(3, 0)] },
  ],
};
const insurgency = insurgencyBySystem(data);

it('按星系列出是哪个海盗势力、腐败到几级', () => {
  expect(insurgency.size).toBe(3);
  expect(insurgency.get(3)).toMatchObject({ factionID: 500011, corruption: { stage: 0 } });
});

it('超过 3 小时没有更新的数据不再使用', () => {
  expect(tooOld(data, 100_000 + 3 * 3600)).toBe(false);
  expect(tooOld(data, 100_001 + 3 * 3600)).toBe(true);
});

it('只有腐败到最高级的低安可以放拦截泡泡', () => {
  expect(allowsBubbles(0.3, insurgency.get(1))).toBe(true);
  expect(allowsBubbles(0.3, insurgency.get(2))).toBe(false);
  expect(allowsBubbles(0.6, insurgency.get(1))).toBe(false);
  expect(allowsBubbles(-0.2, insurgency.get(1))).toBe(false);
  expect(allowsBubbles(0.3, undefined)).toBe(false);
});

it('腐败按等级上色，合并后取最高的；0 级和没有入侵分得开', () => {
  const corruption = COLORINGS.find((c) => c.id === 'corruption')!;
  const systems = [1, 2, 3, 4].map((id) => ({ id, security: 0.3 }) as MapSystem);
  const colors = systems.map((system) => corruption.color(system, { sources: {}, insurgency }));
  expect(new Set(colors).size).toBe(4);
  expect(colors[3]).toBe(NO_VALUE_COLOR);
  expect(groupColor(corruption, systems[0]!, systems, { sources: {}, insurgency })).toBe(colors[0]);
});
