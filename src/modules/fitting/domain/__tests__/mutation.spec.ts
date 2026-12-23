// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import type { Mutaplasmid } from '@/core/sde';
import { parseEft } from '../eft';
import { computeFit } from '../engine/compute';
import { initEngineFromBytes } from '../engine/esf';
import { NO_EXPORT_DETAILS, findMutaplasmid, type RolledMutation } from '../exportDetails';
import { buildFittingXml, parseFittingXml, xmlSlots } from '../formats';
import { droneKey, droneStacks, normalizeBays, removeDrone, setDroneQuantity, toEft } from '../model';
import {
  clampRoll,
  completeRolls,
  formatMutation,
  fromDisplay,
  highIsGood,
  mutaplasmidsFor,
  mutationRanges,
  parseSingleItem,
  toDisplay,
  withMutation,
  withoutMutation,
} from '../mutation';

const plasmid: Mutaplasmid = {
  id: 900,
  bases: [100],
  ranges: { 50: [0.8, 1.5], 64: [0.9375, 1.2], 20: [0.9, 1.1], 77: [0.5, 2] },
};
const base = new Map([
  [50, 40],
  [64, 2],
  [20, -60],
  [30, 7],
]);
const baseValue = (id: number) => base.get(id);

describe('突变范围', () => {
  it('范围 = 基础值 × 倍率，负数时大小端对调，基础装备没有的属性不突变', () => {
    expect(mutationRanges(plasmid, baseValue)).toEqual(
      expect.arrayContaining([
        { attribute: 50, base: 40, low: 32, high: 60 },
        { attribute: 64, base: 2, low: 1.875, high: 2.4 },
        { attribute: 20, base: -60, low: -66, high: -54 },
      ]),
    );
    expect(mutationRanges(plasmid, baseValue)).toHaveLength(3);
  });

  it('没给的属性用基础值，超出范围的截到边界，范围内的原样保留', () => {
    const rolls = completeRolls(
      plasmid,
      baseValue,
      new Map([
        [50, 999],
        [20, -61.234567],
      ]),
    );
    expect(rolls).toEqual({ 50: 60, 64: 2, 20: -61.234567 });
  });

  it('PyFa 取整到三位小数的边界值不截断', () => {
    const range = { ...plasmid, ranges: { 64: [0.9375, 1.2333] as [number, number] } };
    expect(completeRolls(range, baseValue, new Map([[64, 2 * 0.938]]))).toEqual({ 64: 1.876 });
    expect(completeRolls(range, baseValue, new Map([[64, 1.875]]))).toEqual({ 64: 1.875 });
  });

  it('游戏接口给的数值不截断，多余的属性不带', () => {
    const rolls = new Map([
      [50, 60.0001],
      [30, 7],
    ]);
    expect(completeRolls(plasmid, baseValue, rolls, true)).toEqual({ 50: 60.0001, 64: 2, 20: -60 });
  });

  it('基础值为 0 的属性突变后仍是 0', () => {
    const [range] = mutationRanges({ ...plasmid, ranges: { 9: [0.5, 2] } }, () => 0);
    expect(range).toMatchObject({ low: 0, high: 0 });
    expect(clampRoll(range!, 5)).toBe(0);
  });
});

describe('施加与还原', () => {
  const item = {
    type_id: 100,
    slot: { type: 'high', index: 1 },
    state: 'overload',
    charge: { type_id: 5 },
  } as FitItem;

  it('保留槽位、状态和弹药，还原后和原来一样', () => {
    const mutated = withMutation(item, 200, { base: 100, attributes: { 50: 41 }, mutaplasmid: 900 });
    expect(mutated).toMatchObject({ type_id: 200, state: 'overload', charge: { type_id: 5 } });
    expect(withoutMutation(mutated)).toEqual(item);
  });

  it('按基础装备列出可用的质体', () => {
    const table = new Map([
      [200, [plasmid, { ...plasmid, id: 901, bases: [101] }]],
      [201, [{ ...plasmid, id: 902 }]],
    ]);
    expect(mutaplasmidsFor(table, 100).map((entry) => entry.mutaplasmid.id)).toEqual([900, 902]);
  });

  it('装配里记着质体时直接用，不按数值推断', () => {
    const other = { ...plasmid, id: 903 };
    const mutation: RolledMutation = { base: 100, attributes: { 50: 41 }, mutaplasmid: 903 };
    expect(findMutaplasmid(withMutation(item, 200, mutation), [plasmid, other], baseValue)?.id).toBe(
      903,
    );
  });
});

describe('单件文本', () => {
  it('游戏里的物品链接，聊天记录和转义写法都认', () => {
    const link = { kind: 'link', typeID: 47785, itemID: 1056655515331 };
    expect(parseSingleItem('<url=showinfo:47785//1056655515331>Abyssal</url>')).toEqual(link);
    expect(parseSingleItem('&lt;url=showinfo:47785//1056655515331&gt;x&lt;/url&gt;')).toEqual(link);
    expect(parseSingleItem('<a href="showinfo:47785//1056655515331">x</a>')).toEqual(link);
  });

  it('PyFa 复制的三行文本能读能写', () => {
    const text = 'Web\n  Unstable Web Mutaplasmid\n  cpu 38, maxRange 12000.5';
    const parsed = parseSingleItem(`${text}\n`);
    expect(parsed).toEqual({
      kind: 'text',
      baseName: 'Web',
      mutaplasmidName: 'Unstable Web Mutaplasmid',
      attributes: [
        expect.objectContaining({ name: 'cpu', value: 38 }),
        expect.objectContaining({ name: 'maxRange', value: 12000.5 }),
      ],
    });
    expect(parseSingleItem(`[3] ${text}`)).toEqual(parsed);
    const names: Record<number, string> = { 1: 'Web', 2: 'Unstable Web Mutaplasmid' };
    const attributes = parsed?.kind === 'text' ? parsed.attributes : [];
    expect(formatMutation({ base: 1, mutaplasmid: 2, attributes }, (id) => names[id]!)).toBe(text);
  });

  it('整套装配、单行和多行文本都不是单件', () => {
    expect(parseSingleItem('[Rifter, a]\nDamage Control II')).toBeUndefined();
    expect(parseSingleItem('Damage Control II')).toBeUndefined();
    expect(parseSingleItem('a\nb\nc 1\nd')).toBeUndefined();
    expect(parseSingleItem('<fittings>\n<fitting>')).toBeUndefined();
  });
});

describe('显示单位', () => {
  it.each([
    [101, 5000, 5],
    [108, 0.7, 30],
    [111, 0.875, 12.5],
    [109, 1.1, 10],
    [127, 0.25, 25],
    [undefined, 38, 38],
  ])('单位 %s：%s ↔ %s', (unit, value, shown) => {
    expect(toDisplay(unit, value)).toBeCloseTo(shown, 9);
    expect(fromDisplay(unit, shown)).toBeCloseTo(value, 9);
  });

  it('个别装备的好坏方向和 SDE 相反', () => {
    const speed = { name: 'speedFactor', highIsGood: true };
    expect(highIsGood(65, speed)).toBe(false);
    expect(highIsGood(46, speed)).toBe(true);
  });
});

const drone = (rolls: Record<number, number> | undefined, quantity: number): FitItem =>
  ({
    type_id: rolls ? 60480 : 2185,
    slot: { type: 'drone_bay' },
    state: 'active',
    quantity,
    ...(rolls ? { mutation: { base: 2185, attributes: rolls } } : {}),
  }) as FitItem;

describe('突变无人机', () => {
  const fit = {
    ship: { type_id: 626 },
    items: [drone(undefined, 5), drone({ 64: 2.112 }, 2), drone({ 64: 1.8 }, 1)],
  } as Fit;
  const [plain, strong, weak] = fit.items.map(droneKey) as [string, string, string];

  it('数值不同的分开成组，数值相同的合并', () => {
    expect(droneStacks(fit)).toHaveLength(3);
    expect(plain).toBe('2185');
    const doubled = { ...fit, items: [...fit.items, drone({ 64: 2.112 }, 3)] };
    expect(normalizeBays(doubled).fit.items).toHaveLength(3);
    expect(droneStacks(doubled).find((stack) => stack.key === strong)?.quantity).toBe(5);
  });

  it('改数量、移除只动那一组', () => {
    const next = removeDrone(setDroneQuantity(fit, strong, 4), weak);
    expect(droneStacks(next).map((stack) => stack.quantity)).toEqual([5, 4]);
  });

  const details = {
    ...NO_EXPORT_DETAILS,
    mutation: (item: FitItem) =>
      item.mutation && {
        base: 2185,
        mutaplasmid: 60465,
        attributes: [
          { name: 'damageMultiplier', value: (item.mutation.attributes as Record<number, number>)[64]! },
        ],
      },
  };
  const names: Record<number, string> = {
    626: 'Vexor',
    2185: 'Hammerhead II',
    60465: 'Plasmid',
    60480: 'Mutated',
  };
  const nameOf = (id: number) => names[id]!;

  it('EFT 按 PyFa 的写法带出突变', () => {
    const text = toEft(fit, 'a', nameOf, details);
    expect(text).toContain('Hammerhead II x5\nHammerhead II x2 [1]\nHammerhead II x1 [2]');
    expect(parseEft(text).mutations.map((entry) => entry.attributes[0]!.value)).toEqual([2.112, 1.8]);
  });

  it('XML 带出去的突变能读回来', () => {
    const hardware = xmlSlots(parseFittingXml(buildFittingXml(fit, 'a', nameOf, details))[0]!).items;
    expect(hardware.map((entry) => [entry.quantity, entry.mutation?.mutaplasmid])).toEqual([
      [5, undefined],
      [2, 'Plasmid'],
      [1, 'Plasmid'],
    ]);
  });

  describe('计算', () => {
    const root = process.cwd();
    let skills: Record<number, number> = {};
    beforeAll(async () => {
      // 没有技能时一架无人机都放不出
      const ids = JSON.parse(
        readFileSync(
          join(root, 'src/modules/fitting/domain/__tests__/fixtures/all-skills.json'),
          'utf8',
        ),
      ) as number[];
      skills = Object.fromEntries(ids.map((id) => [id, 5]));
      await initEngineFromBytes(
        new Uint8Array(
          readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm')),
        ),
        new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit/sde/dist/sde.dat'))),
      );
    });

    it('按突变后的伤害系数算，每组按自己的键放出', () => {
      const dps = (item: FitItem) =>
        computeFit({ ship: { type_id: 626 }, items: [item], character: { skills } } as Fit, {
          drones: [{ typeID: item.type_id, key: droneKey(item), count: 2 }],
        }).stats.droneDps;
      const original = dps(drone({ 64: 1.92 }, 2));
      expect(original).toBeGreaterThan(0);
      expect(dps(drone({ 64: 2.112 }, 2)) / original).toBeCloseTo(1.1, 6);
    });
  });
});
