import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load_eft, post_load, type Fit } from '@eveshipfit/dogma-engine';
import { computeFit, type ComputeResult } from '../engine/compute';
import { applyIncoming } from '../engine/incoming';
import { initEngineFromBytes } from '../engine/esf';
import { normalizeBays } from '../model';

/** PyFa 对拍夹具的格式，和“按夹具里的条件用我们的引擎算一遍”；pyfa.spec.ts 和 damageGraph.spec.ts 共用 */

export interface PyfaCase {
  id: string;
  damage: [number, number, number, number];
  security: number;
  skills: number | string;
  mode: number | null;
  states: string;
  drones: Record<string, number>;
  fighters: [number, number][];
  implants: [number, number][];
  boosters: [number, number, number[]][];
  /** 指挥加成：标准加成，和提供加成的装配（efts 里的键，全 5 技能） */
  boosts?: { links: { link: string; strength: number; mindlink: boolean }[]; fits: string[] };
  /** 环境效果的 typeID */
  environment?: number[];
  expected: (number | boolean | null)[];
}

export interface PyfaFixture {
  pyfaSde: number;
  skillIDs: number[];
  /** 装在炮台硬点上的模块 typeID */
  turretTypes: number[];
  singleHitTypes?: number[];
  fields: string[];
  efts: Record<string, string>;
  cases: PyfaCase[];
}

const root = process.cwd();
export const fixtureDir = join(root, 'src/modules/fitting/domain/__tests__/fixtures/pyfa');
export const readFixture = <T extends PyfaFixture = PyfaFixture>(name: string): T =>
  JSON.parse(readFileSync(join(fixtureDir, name), 'utf8')) as T;

/**
 * 对拍用 devDependency @eveshipfit/sde-pyfa 的 SDE。它比 PyFa 生成答案时的数据新
 * （cases.json 的 pyfaSde 仍记 PyFa 的数据版本），数据差异逐条记在 known.json 的 sde-version 类别。
 */
export const initPyfaEngine = () =>
  initEngineFromBytes(
    new Uint8Array(
      readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm')),
    ),
    new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit/sde-pyfa/dist/sde.dat'))),
  );

const RACKS: Record<string, string> = {
  h: 'high',
  m: 'medium',
  l: 'low',
  r: 'rig',
  s: 'subsystem',
  v: 'service',
};
const STATES: Record<string, Fit['items'][number]['state']> = {
  f: 'offline',
  o: 'online',
  a: 'active',
  h: 'overload',
};
const MODULE_RACKS = new Set(Object.values(RACKS));

function skillsOf(entry: PyfaCase, fixture: PyfaFixture): Record<number, number> {
  const levels =
    typeof entry.skills === 'number'
      ? fixture.skillIDs.map(() => entry.skills as number)
      : [...entry.skills].map(Number);
  return Object.fromEntries(fixture.skillIDs.map((id, index) => [id, levels[index]!]));
}

/** 按 PyFa 采用的条件搭好装配，走界面同样的计算 */
export function computeCase(entry: PyfaCase, fixture: PyfaFixture, combat = false): ComputeResult {
  const loaded = load_eft(fixture.efts[entry.id.split('#')[0]!]!);
  const states = new Map(
    entry.states
      .split(' ')
      .filter(Boolean)
      .map((code) => {
        const [, rack, index, state] = /^(\w)(\d+)(\w)$/.exec(code)!;
        return [`${RACKS[rack!]}:${index}`, STATES[state!]!];
      }),
  );
  const items = loaded.items
    .filter((item) => item.slot.type !== 'implant' && item.slot.type !== 'booster')
    .flatMap((item) => {
      if (!MODULE_RACKS.has(item.slot.type)) {
        return [item];
      }
      const key = `${item.slot.type}:${'index' in item.slot ? item.slot.index : ''}`;
      const state = item.slot.type === 'subsystem' ? 'online' : states.get(key);
      // PyFa 没装上的模块（比如槽位不够）这边也不装
      return state ? [{ ...item, state }] : [];
    });
  for (const [typeID, slot] of entry.implants) {
    items.push({ type_id: typeID, slot: { type: 'implant', index: slot }, state: 'online' });
  }
  for (const [typeID, slot] of entry.boosters) {
    items.push({ type_id: typeID, slot: { type: 'booster', index: slot }, state: 'active' });
  }
  const [em, thermal, kinetic, explosive] = entry.damage;
  const damageProfile = { em, thermal, kinetic, explosive };
  const settled = post_load({
    ...loaded,
    ship: entry.mode ? { ...loaded.ship, mode: entry.mode } : loaded.ship,
    items,
    character: { skills: skillsOf(entry, fixture) },
    environment: {
      damage_profile: damageProfile,
      reactive_hardener: 'damage_profile',
      security: 'null_sec',
    },
  });
  // post_load 会按默认效果重设模块状态：和界面一样，用指定的状态覆盖回去
  const fit: Fit = {
    ...settled,
    items: settled.items.map((item) => {
      const key = `${item.slot.type}:${'index' in item.slot ? item.slot.index : ''}`;
      const state =
        MODULE_RACKS.has(item.slot.type) && item.slot.type !== 'subsystem'
          ? states.get(key)
          : undefined;
      return state ? { ...item, state } : item;
    }),
  };
  const source = applyIncoming(normalizeBays(fit).fit, {
    environment: entry.environment,
    links: entry.boosts?.links,
    fits: entry.boosts?.fits.map((id) => ({
      fit: load_eft(fixture.efts[id]!),
      skills: Object.fromEntries(fixture.skillIDs.map((skill) => [skill, 5])),
    })),
  });
  // 界面导入时把发射管里的舰载机收回舰载机舱，放出数量另行传入
  return computeFit(source, {
    drones: Object.entries(entry.drones).map(([typeID, count]) => ({
      typeID: Number(typeID),
      count,
    })),
    // 同一种舰载机占几个发射管时，PyFa 每管一条，我们按种类合计
    fighters: [...new Set(entry.fighters.map(([typeID]) => typeID))].map((typeID) => ({
      typeID,
      count: entry.fighters.reduce((sum, [id, count]) => sum + (id === typeID ? count : 0), 0),
    })),
    boosterEffects: entry.boosters.map(([typeID, , effects]) => ({ typeID, effects })),
    turrets: fixture.turretTypes,
    singleHit: fixture.singleHitTypes,
    damageProfile,
    validate: false,
    combat,
  });
}
