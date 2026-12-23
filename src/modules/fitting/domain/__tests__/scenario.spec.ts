import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import { LINK_CATEGORIES, linkBuffs } from '../boosts';
import { parseScenario, scenarioOf, withoutScenario, withScenario, type Scenario } from '../scenario';
import { decodeScenario, encodeScenario, extractScenario } from '../scenarioLink';

const fitOf = (ship: number): Fit => ({ ship: { type_id: ship }, items: [] });

const scenario: Scenario = {
  boosts: [
    { kind: 'links', link: 'shield_all', strength: 3, mindlink: true },
    { kind: 'links', link: 'armor_rapid', strength: 0, mindlink: false, off: true },
    { kind: 'fit', name: '指挥舰', fit: fitOf(22474), skills: 'current' },
  ],
  environment: [30850, 47439],
};

describe('标准指挥加成', () => {
  it('按满级技能、T2 模块、舰船加成和思维链接相乘', () => {
    // -8 × 1.5 × 1.25 × 1.15 × 1.25
    expect(linkBuffs({ link: 'shield_harmonizing', strength: 3, mindlink: true })).toEqual([
      { id: 10, value: expect.closeTo(-21.5625, 8) as number },
    ]);
    expect(linkBuffs({ link: 'skirmish_evasive', strength: 0, mindlink: false })).toEqual([
      { id: 20, value: expect.closeTo(-11.25, 8) as number },
      { id: 60, value: expect.closeTo(-11.25, 8) as number },
    ]);
  });

  it('整类等于各单项合起来，每个加成都有数值', () => {
    for (const category of LINK_CATEGORIES) {
      const all = linkBuffs({ link: category.key, strength: 0, mindlink: false });
      const single = category.links.flatMap((link) =>
        linkBuffs({ link: link.key, strength: 0, mindlink: false }),
      );
      expect(all).toEqual(single);
      expect(all.every((buff) => Number.isFinite(buff.value))).toBe(true);
    }
  });
});

describe('装配的附加条件', () => {
  it('空条件不留字段，装配和以前一样', () => {
    const fit = fitOf(587);
    expect(withScenario(fit, { boosts: [], environment: [] })).toEqual(fit);
    expect(withoutScenario(withScenario(fit, scenario))).toEqual(fit);
    expect(scenarioOf(withScenario(fit, scenario))).toEqual(scenario);
  });

  it('只留认得的部分', () => {
    expect(parseScenario(null)).toEqual({});
    expect(
      parseScenario({
        boosts: [
          { kind: 'links', link: 'nope', strength: 1 },
          { kind: 'links', link: 'mining_all', strength: 99 },
          { kind: 'fit', fit: { ship: {} } },
          null,
        ],
        // 不认识的类型去掉；虫洞和风暴不会同时出现，留后选的
        environment: [587, 'x', 30845, 56064, 56064],
      }),
    ).toEqual({
      boosts: [{ kind: 'links', link: 'mining_all', strength: 0, mindlink: false }],
      environment: [56064],
    });
  });

  it('分享参数往返一致，没有条件时不加参数', async () => {
    const exportLink = async (fit: Fit) => `esf1:ship${fit.ship.type_id}`;
    const importLink = async (esf: string) => fitOf(Number(esf.replace('ship', '')));
    expect(await encodeScenario({}, exportLink)).toBeUndefined();
    const text = (await encodeScenario(scenario, exportLink))!;
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodeScenario(text, importLink)).toEqual(scenario);
    expect(extractScenario(`https://example.org/fitting?fit=esf1:abc&scenario=${text}`)).toBe(text);
  });

  it('坏掉的参数当作没有条件；读不出的加成来源跳过', async () => {
    expect(await decodeScenario('%%%', async () => fitOf(1))).toEqual({});
    expect(await decodeScenario('bnVsbA', async () => fitOf(1))).toEqual({});
    const text = (await encodeScenario(scenario, async () => 'x'))!;
    const decoded = await decodeScenario(text, async () => {
      throw new Error('bad link');
    });
    expect(decoded.boosts).toHaveLength(2);
  });
});
