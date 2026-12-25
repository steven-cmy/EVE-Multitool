import { describe, expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import { COLORINGS, type ColoringData } from '../coloring';
import type { FwSystem, Sovereignty } from '../activity';

const system = { id: 1, factionID: 0 } as MapSystem;
const paint = (id: string, data: ColoringData, at = system) =>
  COLORINGS.find((c) => c.id === id)!.color(at, data);
const NONE = '#4a5160';

describe('着色', () => {
  it('势力战争可以只看一方占领的星系', () => {
    const row = { occupier: 500001, contested: 'contested', points: 30, threshold: 100 };
    const sources = { factionWarfare: new Map([[1, row as FwSystem]]) };
    const all = paint('factionWarfare', { sources, variant: 'all' });
    expect(all).not.toBe(NONE);
    expect(paint('factionWarfare', { sources, variant: 'caldari' })).toBe(all);
    expect(paint('factionWarfare', { sources, variant: 'amarr' })).toBe(NONE);
    const warzone = COLORINGS.find((c) => c.id === 'warzone')!;
    expect(warzone.values!(sources, '')).toEqual(new Map([[1, 30]]));
  });

  it('NPC 势力不画玩家联盟占领的星系', () => {
    const owned = (row: Sovereignty) => ({ sources: { sovereignty: new Map([[1, row]]) } });
    expect(paint('factions', owned({ allianceID: 99 }))).toBe(NONE);
    expect(paint('factions', owned({ factionID: 500001 }))).not.toBe(NONE);
  });

  it('新占领的星系按占领了多久上色', () => {
    const since = (days: number) => ({
      sources: {
        sovereignty: new Map([
          [1, { allianceID: 9, claimedSince: new Date(Date.now() - days * 864e5).toISOString() }],
        ]),
      },
    });
    const colors = [0.5, 5, 20, 60, 100].map((days) => paint('sovGain', since(days)));
    expect(new Set(colors).size).toBe(5);
    expect(colors[4]).toBe(NONE);
  });
});
