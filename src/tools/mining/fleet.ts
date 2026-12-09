/**
 * 多矿工：每个矿工一套独立配置（角色、舰船、模块等），产量相加。
 * 第一个矿工就是原来的单人配置（`mining-setup-v1`，格式不变），其余存在 `mining-fleet-v1`。
 * 运输船是整队共用的，取第一个矿工的值。
 */
import { reactive, watch } from 'vue';
import type { MinerKind } from './catalog';
import type { CrystalState, OreMining } from './setup';
import { normalizeSetup, resetSharedSetup, sharedSetup, type Setup } from './sharedSetup';

export const FLEET_KEY = 'mining-fleet-v1';
export const LEAD_ID = 'lead';

export interface Miner {
  id: string;
  setup: Setup;
}

export interface Fleet {
  miners: Miner[];
}

const readOthers = (): Miner[] => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(FLEET_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return (parsed as Partial<Miner>[]).flatMap((entry) =>
      entry && typeof entry.id === 'string' && entry.id !== LEAD_ID && entry.setup
        ? [{ id: entry.id, setup: normalizeSetup(entry.setup as unknown as Record<string, unknown>) }]
        : [],
    );
  } catch {
    return [];
  }
};

let shared: Fleet | undefined;

export const sharedFleet = (): Fleet => {
  if (!shared) {
    const fleet = reactive<Fleet>({ miners: [{ id: LEAD_ID, setup: sharedSetup() }, ...readOthers()] }) as Fleet;
    watch(
      () => JSON.stringify(fleet.miners.slice(1)),
      (value) => {
        try {
          localStorage.setItem(FLEET_KEY, value);
        } catch {
          // 忽略存储错误
        }
      },
    );
    shared = fleet;
  }
  return shared;
};

/** 仅测试用 */
export const resetSharedFleet = () => {
  shared = undefined;
  resetSharedSetup();
};

const copyOf = (setup: Setup): Setup => normalizeSetup(JSON.parse(JSON.stringify(setup)) as Record<string, unknown>);

/** 新矿工复制第一个矿工的配置，之后各改各的；返回新矿工的 id */
export const addMiner = (fleet: Fleet): string => {
  const id = `miner-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  fleet.miners.push({ id, setup: copyOf(fleet.miners[0]!.setup) });
  return id;
};

/** 移除一个矿工，至少保留一个；返回移除后应当选中的 id */
export const removeMiner = (fleet: Fleet, id: string): string => {
  const index = fleet.miners.findIndex((miner) => miner.id === id);
  if (index < 0 || fleet.miners.length < 2) return id;
  if (index === 0) {
    // 第一个矿工的配置对象是固定的：把第二个的内容挪进来，运输船保持原值
    const [lead, next] = fleet.miners as [Miner, Miner];
    Object.assign(lead.setup, copyOf(next.setup), { haulCapacity: lead.setup.haulCapacity });
    fleet.miners.splice(1, 1);
    return lead.id;
  }
  fleet.miners.splice(index, 1);
  return fleet.miners[index - 1]!.id;
};

/** 明细表里一个矿工的一行 */
export interface MinerInfo {
  character: string;
  ship: string;
  module: string;
  count: number;
  cycleSeconds: number;
  m3PerHour: number;
  effectiveM3PerHour: number;
  holdCapacity: number | undefined;
  holdFillSeconds: number | undefined;
}

/** 单个矿工交出来的矿石 / 冰结果 */
export interface MiningRate {
  kind: MinerKind;
  mine: (ore: { typeID: number; groupID: number }) => OreMining;
  /** 晶体名称，用于表格里显示 */
  crystalName: (typeID: number) => string;
  info: MinerInfo;
}

/** 单个矿工交出来的气云结果 */
export interface HarvestRate {
  info: MinerInfo;
}

export interface FleetCrystal {
  state: CrystalState;
  name: string | undefined;
}

export interface FleetOreRate {
  kind: MinerKind;
  haulCapacity: number | undefined;
  labels: string[];
  mine: (ore: { typeID: number; groupID: number }) => {
    m3PerHour: number;
    /** 与 labels 一一对应 */
    perMiner: number[];
    /** 各矿工用到的晶体，去重 */
    crystals: FleetCrystal[];
  };
}

export interface FleetGasRate {
  m3PerHour: number;
  /** 全队的舱容量之和；都没有时 undefined */
  holdCapacity: number | undefined;
  labels: string[];
  perMiner: number[];
}

export interface Labelled<T> {
  label: string;
  rate: T;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

export const combineOreRates = (
  miners: readonly Labelled<MiningRate>[],
  haulCapacity: number,
): FleetOreRate | undefined => {
  const first = miners[0];
  if (!first) return undefined;
  return {
    kind: first.rate.kind,
    haulCapacity: haulCapacity > 0 ? haulCapacity : undefined,
    labels: miners.map((miner) => miner.label),
    mine: (ore) => {
      const crystals = new Map<string, FleetCrystal>();
      const perMiner = miners.map(({ rate }) => {
        const mined = rate.mine(ore);
        if (mined.crystal && mined.crystalState !== 'none') {
          crystals.set(`${mined.crystal.typeID}:${mined.crystalState}`, {
            state: mined.crystalState,
            name: rate.crystalName(mined.crystal.typeID),
          });
        }
        return mined.result.effectiveM3PerHour;
      });
      return { m3PerHour: sum(perMiner), perMiner, crystals: [...crystals.values()] };
    },
  };
};

export interface FleetTotals {
  m3PerHour: number;
  effectiveM3PerHour: number;
  holdCapacity: number | undefined;
}

export const fleetTotals = (infos: readonly MinerInfo[]): FleetTotals => {
  const holds = infos.flatMap((info) => (info.holdCapacity ? [info.holdCapacity] : []));
  return {
    m3PerHour: sum(infos.map((info) => info.m3PerHour)),
    effectiveM3PerHour: sum(infos.map((info) => info.effectiveM3PerHour)),
    holdCapacity: holds.length > 0 ? sum(holds) : undefined,
  };
};

export const combineGasRates = (miners: readonly Labelled<HarvestRate>[]): FleetGasRate | undefined => {
  if (miners.length === 0) return undefined;
  const totals = fleetTotals(miners.map((miner) => miner.rate.info));
  return {
    m3PerHour: totals.effectiveM3PerHour,
    holdCapacity: totals.holdCapacity,
    labels: miners.map((miner) => miner.label),
    perMiner: miners.map((miner) => miner.rate.info.effectiveM3PerHour),
  };
};
