import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AffectingSkill } from '../engine/skillImpact';
import { skillImpact } from '../engine/skillImpact';
import { buildFitFromEft, initEngineFromBytes } from '../engine/esf';
import { skillGroupOf } from '../skillGroups';

const root = process.cwd();
const GUNNERY = 3300;
const SMALL_PROJECTILE = 3302;
const RAPID_FIRING = 3310;
const SHARPSHOOTER = 3311;
const SURGICAL_STRIKE = 3315;
const WEAPON_UPGRADES = 3318;
const MINMATAR_FRIGATE = 3331;
const NAVIGATION = 3449;
const SKILLS = [
  GUNNERY,
  SMALL_PROJECTILE,
  RAPID_FIRING,
  SHARPSHOOTER,
  SURGICAL_STRIKE,
  WEAPON_UPGRADES,
  MINMATAR_FRIGATE,
  NAVIGATION,
];
const EFT = `[Rifter, Skill impact]

1MN Afterburner I

200mm AutoCannon I, EMP S
`;
const GUN = { kind: 'high', index: 0 } as const;

beforeAll(async () => {
  const engine = join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm');
  const sde = join(root, 'node_modules/@eveshipfit/sde/dist/sde.dat');
  await initEngineFromBytes(
    new Uint8Array(readFileSync(engine)),
    new Uint8Array(readFileSync(sde)),
  );
});

const impact = (levels: Record<number, number>) =>
  skillImpact(buildFitFromEft(EFT, levels), GUN, SKILLS);
const find = (list: AffectingSkill[], typeID: number) =>
  list.find((skill) => skill.typeID === typeID);
const all5 = Object.fromEntries(SKILLS.map((id) => [id, 5]));

describe('影响一件装备的技能', () => {
  it('直接影响和经过船体加成影响的技能都列出，无关的不列', () => {
    const list = impact(all5);
    const ids = list.map((skill) => skill.typeID);
    expect(ids).toEqual(
      expect.arrayContaining([
        GUNNERY,
        SMALL_PROJECTILE,
        RAPID_FIRING,
        SHARPSHOOTER,
        SURGICAL_STRIKE,
        WEAPON_UPGRADES,
        MINMATAR_FRIGATE,
      ]),
    );
    expect(ids).not.toContain(NAVIGATION);
  });

  it('数值和 0 级相比：小型射弹炮台 5 级伤害 +25%，武器升级 5 级 CPU -25%', () => {
    const list = impact(all5);
    const damage = find(list, SMALL_PROJECTILE)!.effects.find((e) => e.attributeID === 64)!;
    expect(damage.value / damage.without).toBeCloseTo(1.25, 6);
    const cpu = find(list, WEAPON_UPGRADES)!.effects.find((e) => e.attributeID === 50)!;
    expect(cpu.value / cpu.without).toBeCloseTo(0.75, 6);
  });

  it('没学的技能也列出，等级是 0，数值没有变化', () => {
    const skill = find(impact({ [GUNNERY]: 3 }), SMALL_PROJECTILE)!;
    expect(skill.level).toBe(0);
    expect(skill.effects.every((effect) => effect.value === effect.without)).toBe(true);
  });

  it('空槽位没有结果', () => {
    expect(skillImpact(buildFitFromEft(EFT, all5), { kind: 'low', index: 0 }, SKILLS)).toEqual([]);
  });

  it('属性分组：没列出的算装备效果', () => {
    expect([50, 6, 64, 51, 54, 160, 1211, 68].map(skillGroupOf)).toEqual([
      'fitting',
      'capacitor',
      'damage',
      'rate',
      'range',
      'precision',
      'heat',
      'effect',
    ]);
  });
});
