// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { load_dna, load_eft, post_load, save_eft, type Fit } from '@eveshipfit/dogma-engine';
import { computeFit } from '../engine/compute';
import { initEngineFromBytes } from '../engine/esf';
import { buildEsiFitting } from '../esiFitting';
import { buildDna, buildFittingXml } from '../formats';
import { allocateFighters } from '../launch';
import { fighterStacks, normalizeBays, setModule, setShip } from '../model';
import { podToCargo } from '../pod';
import { shipAllowed } from '../shipFilter';
import { hasCore, installCore, removeCore } from '../structureCore';
import { buildPriceItems } from '../priceItems';
import { moduleSlotKind, slotKindFromCode } from '../slots';
import type { FittingIndexRow } from '@/core/sde';

/** Upwell 建筑：服务槽、功率状态、燃料、安全等级限制、Standup 舰载机 */

const root = process.cwd();
beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(
      readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm')),
    ),
    new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit/sde/dist/sde.dat'))),
  );
});

const ASTRAHUS = 35832;
const CLONING = 35894;

const load = (eft: string, security: 'high_sec' | 'low_sec' | 'null_sec' = 'null_sec'): Fit =>
  normalizeBays(post_load({ ...load_eft(eft), character: { skills: {} }, environment: { security } }))
    .fit;
const astrahus = '[Astrahus, test]\n\nStandup Cloning Center I\n';

describe('服务模块和燃料', () => {
  it('服务模块在线时是全功率，护盾是低功率时的 4 倍，按小时算燃料', () => {
    const online = computeFit(load(astrahus)).stats;
    expect(online.slots.service).toBe(3);
    expect(online.structure).toMatchObject({ fullPower: true, securityBlocked: 0 });
    expect(online.structure!.fuelPerHour).toBeCloseTo(7.5, 6);

    const fit = load(astrahus);
    const offline = computeFit({
      ...fit,
      items: fit.items.map((item) => ({ ...item, state: 'offline' as const })),
    }).stats;
    expect(offline.structure).toMatchObject({ fullPower: false, fuelPerHour: 0, fuelToOnline: 0 });
    expect(online.shieldHp / offline.shieldHp).toBeCloseTo(4, 6);
  });

  it('舰船没有建筑数据', () => {
    const { stats } = computeFit(load('[Rifter, test]\n\nDamage Control II\n'));
    expect(stats.structure).toBeUndefined();
    expect(stats.slots.service).toBe(0);
  });

  it('服务模块没有激活状态，导入时标成激活的改为在线', () => {
    const fit = {
      ship: { type_id: ASTRAHUS },
      items: [{ type_id: CLONING, slot: { type: 'service', index: 0 }, state: 'active' }],
    } as unknown as Fit;
    expect(normalizeBays(fit).fit.items[0]!.state).toBe('online');
  });
});

describe('安全等级', () => {
  const eft = '[Astrahus, test]\n\nStandup Warp Disruption Burst Projector\n';

  it('只能在 0.0 上线的装备在低安和高安不参与计算', () => {
    const blocked = (security: 'high_sec' | 'low_sec' | 'null_sec') =>
      computeFit(load(eft, security)).stats.structure!.securityBlocked;
    expect(blocked('null_sec')).toBe(0);
    expect(blocked('low_sec')).toBe(1);
    expect(blocked('high_sec')).toBe(1);
  });
});

describe('Standup 舰载机', () => {
  it('按建筑自己的发射管分配', () => {
    const fit = load('[Astrahus, test]\n\nStandup Einherji I x90\n');
    const { limits } = computeFit(fit);
    const [stack] = fighterStacks(fit);
    expect(limits.fighterClass[stack!.typeID]).toBe('standupLight');
    expect(limits.classTubes.standupLight).toBe(3);
    const { counts } = allocateFighters([stack!], { [stack!.typeID]: 90 }, limits);
    expect(counts[stack!.typeID]).toBe(limits.squadronSize[stack!.typeID]! * 3);
  });
});

describe('导入导出', () => {
  const nameOf = (id: number) => ({ [ASTRAHUS]: 'Astrahus', [CLONING]: 'Cloning' })[id] ?? `#${id}`;
  const fit = setModule(
    { ship: { type_id: ASTRAHUS }, items: [] } as unknown as Fit,
    'service',
    1,
    CLONING,
  );

  it('EFT 保留服务槽的位置', () => {
    const again = load_eft(save_eft(fit));
    expect(again.items).toMatchObject([{ type_id: CLONING, slot: { type: 'service', index: 1 } }]);
  });

  it('DNA 带上服务模块', () => {
    const [item] = load_dna(buildDna(fit)).items;
    expect(item).toMatchObject({ type_id: CLONING, slot: { type: 'service' } });
  });

  it('XML 和 ESI 用服务槽', () => {
    expect(buildFittingXml(fit, 'test', nameOf)).toContain('slot="service slot 1"');
    expect(buildEsiFitting(fit, 'test').items[0]!.flag).toBe('ServiceSlot1');
  });
});

describe('量子芯', () => {
  const CORE = 56201;
  const empty = { ship: { type_id: ASTRAHUS }, items: [] } as unknown as Fit;

  it('只装一个，可以取下', () => {
    const twice = installCore(installCore(empty, CORE), CORE);
    expect(twice.items).toMatchObject([{ type_id: CORE, slot: { type: 'cargo' }, quantity: 1 }]);
    expect(hasCore(twice, CORE)).toBe(true);
    expect(removeCore(twice, CORE).items).toEqual([]);
    expect(removeCore(empty, CORE)).toBe(empty);
  });

  it('EFT 往返后仍是装上的，估价算一个', () => {
    const fit = installCore(empty, CORE);
    expect(hasCore(load_eft(save_eft(fit)), CORE)).toBe(true);
    expect(buildPriceItems(fit, true, new Map())).toContainEqual({ typeID: CORE, quantity: 1 });
    expect(buildEsiFitting(fit, 'test').items).toMatchObject([{ type_id: CORE, flag: 'Cargo' }]);
  });

  it('不改变计算结果', () => {
    const fit = load(astrahus);
    expect(computeFit(installCore(fit, CORE)).stats).toEqual(computeFit(fit).stats);
  });
});

describe('建筑和舰船互换', () => {
  const items = [
    { type_id: 1, slot: { type: 'implant', index: 1 }, state: 'online' },
    { type_id: 2, slot: { type: 'drone_bay' }, state: 'active', quantity: 5 },
    { type_id: 3, slot: { type: 'fighter_bay' }, state: 'active', quantity: 9 },
    { type_id: 4, slot: { type: 'cargo' }, state: 'offline', quantity: 10 },
  ];
  const ship = { ship: { type_id: 587 }, items } as unknown as Fit;

  it('只留货柜；同类互换照旧', () => {
    expect(setShip(ship, ASTRAHUS, false).items.map((item) => item.type_id)).toEqual([4]);
    expect(setShip(ship, 588).items).toHaveLength(4);
  });

  it('导入到建筑的植入体放进货柜', () => {
    const settled = podToCargo(ship);
    expect(settled.items.some((item) => item.slot.type === 'implant')).toBe(false);
    expect(settled.items).toContainEqual(
      expect.objectContaining({ type_id: 1, slot: { type: 'cargo' }, quantity: 1 }),
    );
  });
});

describe('可装配的范围', () => {
  const row = (category: number, group: number, slot: number, market = 1): FittingIndexRow =>
    [9, category, group, 1, market, slot, 0, 0, 0, 0, 0, 0] as FittingIndexRow;
  const citadel = { typeID: ASTRAHUS, groupID: 1657, categoryID: 65 };
  const carrier = { typeID: 23757, groupID: 547, categoryID: 6 };

  it('服务槽的标记效果和索引代码', () => {
    expect(moduleSlotKind([6306])).toBe('service');
    expect(slotKindFromCode(6)).toBe('service');
  });

  it('舰载机各用各的', () => {
    expect(shipAllowed(row(87, 4777, 0), citadel)).toBe(true);
    expect(shipAllowed(row(87, 4777, 0), carrier)).toBe(false);
    expect(shipAllowed(row(87, 1652, 0), citadel)).toBe(false);
    expect(shipAllowed(row(87, 1652, 0), carrier)).toBe(true);
  });

  it('量子芯只有本建筑要求的那一种能装', () => {
    const core = row(66, 4086, 0);
    expect(shipAllowed(core, { ...citadel, coreTypeID: 9 })).toBe(true);
    expect(shipAllowed(core, { ...citadel, coreTypeID: 10 })).toBe(false);
    expect(shipAllowed(core, citadel)).toBe(false);
    expect(shipAllowed(core, carrier)).toBe(false);
  });

  it('建筑没有无人机和植入体；没有槽位或市场分组的建筑物品装不上', () => {
    expect(shipAllowed(row(18, 100, 0), citadel)).toBe(false);
    expect(shipAllowed(row(20, 300, 0), citadel)).toBe(false);
    expect(shipAllowed(row(66, 1984, 4, 0), citadel)).toBe(false);
    expect(shipAllowed(row(66, 1415, 6), citadel)).toBe(true);
  });
});
