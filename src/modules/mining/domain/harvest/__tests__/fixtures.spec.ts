import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeHarvest } from '../engine';

/** 文档夹具：EVE University Wiki「Gas cloud harvesting」的数字，不是游戏截图 */
const dir = join(process.cwd(), 'src/modules/mining/domain/harvest/__tests__/fixtures');

interface Case {
  name: string;
  module: { amount: number; durationMs: number; wasteMultiplier: number; wasteProbability: number };
  expected: {
    cycleSeconds: number;
    cycleYield: number;
    perMinute: number;
    wasteMultiplier: number;
    wasteProbability: number;
  };
}
interface Fixture {
  id: string;
  source: { wikiPage: string; retrievedAt: string };
  licence: string;
  cases: Case[];
}

const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
const fixtures = files.map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as Fixture);

describe.each(fixtures)('$id', (fixture) => {
  it('格式齐全', () => {
    expect(fixture.source.wikiPage).toMatch(/^https:\/\/wiki\.eveuniversity\.org\//);
    expect(fixture.source.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fixture.licence).toContain('CC BY-SA');
    expect(fixture.cases.length).toBeGreaterThan(0);
  });

  it.each(fixture.cases)('$name', ({ module, expected }) => {
    const result = computeHarvest({
      module: { typeID: 0, kind: 'scoop', requiredLevel: 1, ...module },
      moduleCount: 1,
      unitVolume: 1,
    });
    expect(result.cycleSeconds).toBeCloseTo(expected.cycleSeconds, 6);
    expect(result.cycleYield).toBeCloseTo(expected.cycleYield, 6);
    expect(result.m3PerHour / 60).toBeCloseTo(expected.perMinute, 6);
    expect(module.wasteMultiplier).toBe(expected.wasteMultiplier);
    expect(result.wasteProbability).toBeCloseTo(expected.wasteProbability, 6);
  });
});
