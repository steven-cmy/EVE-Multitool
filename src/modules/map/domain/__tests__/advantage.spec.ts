import { afterEach, expect, it, vi } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import type { FwSystem } from '../activity';
import { advantageBySystem, advantageLeads, loadAdvantage } from '../advantage';
import { COLORINGS, NO_VALUE_COLOR } from '../coloring';
import { discDetail, discText } from '../discText';

const base = vi.hoisted(() => ({ url: 'https://backend' }));
vi.mock('@/core/backend', () => ({
  backendBase: () => base.url,
  backendUrl: (path: string) => base.url + path,
}));
afterEach(() => (base.url = 'https://backend'));

const data = {
  fetchedAt: 100_000,
  systems: [
    { systemId: 1, factions: [{ factionId: 500001, total: 80 }, { factionId: 500004, total: 10 }] },
    // 海盗势力的不算，没有列出的是 0
    { systemId: 2, factions: [{ factionId: 500010, total: 90 }, { factionId: 500004, total: 20 }] },
    { systemId: 3, factions: [] },
  ],
};
const war = new Map([1, 2, 3, 4].map((id) => [id, { occupier: 500001 } as FwSystem]));

it('占领方减去交战的对方；没有数据的星系不算', () => {
  const leads = advantageLeads(war, advantageBySystem(data));
  expect([...leads]).toEqual([
    [1, 70],
    [2, -20],
    [3, 0],
  ]);
});

it('按领先多少分色，圆里写带正负号的差；没有数据的不写成 0', () => {
  const coloring = COLORINGS.find(({ id }) => id === 'advantage')!;
  const values = new Map([
    [1, 70],
    [2, -20],
    [3, 0],
    [4, -50],
    [5, 1],
  ]);
  const colored = { sources: {}, values };
  const at = (id: number) => ({ id }) as MapSystem;
  const colors = [1, 2, 3, 4, 5, 6].map((id) => coloring.color(at(id), colored));
  expect(new Set(colors).size).toBe(6);
  expect(colors[5]).toBe(NO_VALUE_COLOR);
  expect([1, 2, 3, 6].map((id) => discText(at(id), coloring, colored))).toEqual([
    '+70',
    '-20',
    '',
    '',
  ]);
  expect(discDetail(at(2), coloring, colored, 'en')).toEqual({
    key: 'map.advantage.by.attacker',
    params: { value: 20 },
  });
  expect(discDetail(at(3), coloring, colored, 'en')).toBe('0');
  expect(discDetail(at(6), coloring, colored, 'en')).toBeUndefined();
});

it('没有后端、请求失败、超过 3 小时没有更新都算取不到', async () => {
  const reply = (status = 200) =>
    vi.fn(async () => new Response(JSON.stringify(data), { status })) as unknown as typeof fetch;
  const day = 100_000;
  await expect(loadAdvantage(reply(), day + 3 * 3600)).resolves.toHaveProperty('size', 3);
  await expect(loadAdvantage(reply(), day + 3 * 3600 + 1)).rejects.toThrow('too old');
  await expect(loadAdvantage(reply(503), day)).rejects.toThrow('503');
  base.url = '';
  await expect(loadAdvantage(reply(), day)).rejects.toThrow('no backend');
});
