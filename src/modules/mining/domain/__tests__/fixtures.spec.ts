import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCrystal } from '../catalog';
import { stackedMultiplier, stackingFactor } from '../engine';

/** 文档夹具：EVE University Wiki「Stacking penalties」「Mining crystals」的数字，不是游戏截图 */
const dir = join(process.cwd(), 'src/modules/mining/domain/__tests__/fixtures');

interface Fixture {
  id: string;
  source: { wikiPage: string; retrievedAt: string };
  licence: string;
  kind: 'stacking' | 'crystal';
  cases: Record<string, unknown>[];
}

const fixtures = readdirSync(dir)
  .filter((name) => name.endsWith('.json'))
  .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as Fixture);

/** 每个用例复算出一组 [实际, 期望, 容差]，统一断言 */
const recompute = (kind: Fixture['kind'], item: Record<string, unknown>): [number, number, number][] => {
  if (kind === 'stacking') {
    const tolerance = item.tolerance as number;
    if (Array.isArray(item.effectiveness)) {
      return (item.effectiveness as number[]).map((expected, index) => [stackingFactor(index), expected, tolerance]);
    }
    return [[stackedMultiplier(item.percents as number[]), item.expectedMultiplier as number, tolerance]];
  }
  const crystal = item.crystal as Record<string, number>;
  const expected = item.expected as Record<string, number>;
  const parsed = parseCrystal(1, 482, {
    dogmaAttributes: [
      { attributeID: 782, value: crystal.yieldMultiplier! },
      { attributeID: 3161, value: crystal.durationMultiplier! },
      { attributeID: 3160, value: crystal.wasteProbabilityBonus! },
    ],
  });
  return [
    [parsed?.yieldMultiplier ?? Number.NaN, expected.yieldMultiplier!, 1e-9],
    [parsed?.durationMultiplier ?? Number.NaN, expected.durationMultiplier!, 1e-9],
    [parsed?.wasteProbabilityBonus ?? Number.NaN, expected.wasteProbabilityBonus!, 1e-9],
  ];
};

describe.each(fixtures)('$id', (fixture) => {
  it('格式齐全', () => {
    expect(fixture.source.wikiPage).toMatch(/^https:\/\/wiki\.eveuniversity\.org\//);
    expect(fixture.source.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fixture.licence).toContain('CC BY-SA');
    expect(fixture.cases.length).toBeGreaterThan(0);
  });

  it.each(fixture.cases.map((item) => [item.name as string, item] as const))('%s', (_name, item) => {
    const errors = recompute(fixture.kind, item).map(([actual, expected, tolerance]) => ({
      ok: Math.abs(actual - expected) <= tolerance,
      actual,
      expected,
    }));
    expect(errors.filter((entry) => !entry.ok)).toEqual([]);
  });
});
