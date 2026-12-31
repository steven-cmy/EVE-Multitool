import wasmUrl from '@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm?url';
import wasmInit, {
  calculate,
  load_eft,
  load_names,
  load_sde,
  post_load,
  type Calculation,
  type DamageProfile,
  type Environment,
  type Fit as EsfFit,
  type FitItem,
} from '@eveshipfit/dogma-engine';
import { NO_CORRECTION, type DpsCorrection } from './dpsCorrections';
import { ATTRIBUTES, esfAttribute } from './esfAttributes';
import type { ModuleColumns } from './moduleColumns';
import type { ShipHeat } from '../heatOrder';
import type { StructureStats } from './structure';
import { droneKey, stackKey } from '../model';

/**
 * dogma-engine 适配层。
 *
 * 浏览器：`initEngine` 加载 wasm、下载 `esf/sde.dat.gz` 并解压，再 `load_sde`（只能调用一次）。
 * 测试：`initEngineFromBytes` 直接喂 wasm 与未压缩的 `sde.dat`。
 */

export type EngineStage = 'engine' | 'data' | 'init';
export type EngineProgress = (stage: EngineStage, loaded: number, total: number) => void;

let initPromise: Promise<void> | null = null;

const readBody = async (
  response: Response,
  onProgress?: (loaded: number) => void,
): Promise<Uint8Array> => {
  if (!response.body) {
    return new Uint8Array(await response.arrayBuffer());
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    loaded += value.length;
    onProgress?.(loaded);
  }

  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
};

export { post_load };

const gunzip = async (bytes: Uint8Array): Promise<Uint8Array> => {
  // Vite dev 会把 .gz 当成预压缩文件并自动加 Content-Encoding: gzip，
  // 浏览器解压后拿到的已经是原始数据；用 gzip 魔数判断，避免二次解压报 "Failed to fetch"。
  const isGzip = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!isGzip) {
    return bytes;
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support DecompressionStream');
  }
  const stream = new Blob([bytes as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

export function initEngine(onProgress?: EngineProgress, sdeUrl?: string): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      onProgress?.('engine', 0, 1);
      // 显式传 wasm URL：默认的 import.meta.url 在 Vite 预打包后会失效（Failed to fetch）
      try {
        await wasmInit({ module_or_path: wasmUrl });
      } catch (error) {
        throw new Error(`wasm init failed (${wasmUrl}): ${String(error)}`);
      }
      onProgress?.('engine', 1, 1);

      // 相对路径：vite.config.ts 的 base 是 './'
      const url = sdeUrl ?? `${import.meta.env.BASE_URL}esf/sde.dat.gz`;
      let response: Response;
      try {
        response = await fetch(url);
      } catch (error) {
        throw new Error(`sde download failed (${url}): ${String(error)}`);
      }
      if (!response.ok) {
        throw new Error(`failed to load ${url}: HTTP ${response.status}`);
      }
      const total = Number(response.headers.get('content-length') ?? 0);
      const compressed = await readBody(response, (loaded) => onProgress?.('data', loaded, total));
      const sde = await gunzip(compressed);
      load_sde(sde);
      onProgress?.('init', 1, 1);
    })().catch((error) => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

export async function fetchNames(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`failed to load ${url}: HTTP ${response.status}`);
  }
  return gunzip(await readBody(response));
}

let namesPromise: Promise<void> | null = null;

/**
 * 引擎默认只认英文物品名；中文等客户端复制出来的 EFT 需要先载入 names.dat。
 * 只在遇到不认识的名字时才下载，`load_names` 只能调用一次。
 */
export async function loadEftAnyLanguage(
  eft: string,
  getNames: () => Promise<Uint8Array>,
): Promise<EsfFit> {
  try {
    return load_eft(eft);
  } catch (error) {
    if (!/unknown type/i.test(String(error))) {
      throw error;
    }
    namesPromise ??= getNames()
      .then((bytes) => {
        load_names(bytes);
      })
      .catch((failure) => {
        namesPromise = null;
        throw failure;
      });
    await namesPromise;
    return load_eft(eft);
  }
}

/** 引擎的槽位 → EFT 空槽位里的写法 */
const EMPTY_RACK: Partial<Record<string, string>> = {
  low: 'Low',
  medium: 'Med',
  high: 'High',
  rig: 'Rig',
  subsystem: 'Subsystem',
  service: 'Service',
};

/** 这一行 EFT 属于哪一排（EFT 写法）；不是装在槽位上的物品，或认不出时为 undefined */
function rackOfLine(line: string): string | undefined {
  const empty = /^\s*\[empty (\w+) slot\]\s*$/i.exec(line)?.[1]?.toLowerCase();
  if (empty) {
    return Object.values(EMPTY_RACK).find((rack) => rack?.toLowerCase() === empty);
  }
  try {
    // 突变编号要有对应的突变段才能读，这里只看装备本身
    const item = load_eft(`[Rifter, x]\n${line.replace(/\s*\[\d+\]\s*$/, '')}\n`).items[0];
    return item && EMPTY_RACK[item.slot.type];
  } catch {
    return undefined;
  }
}

/** 按同一段里最近的装备判断第 `at` 行是哪一排的空槽，写成引擎认识的空槽 */
function emptySlotAt(lines: readonly string[], at: number): string | undefined {
  for (const step of [-1, 1]) {
    for (let index = at + step; index > 0 && lines[index]?.trim(); index += step) {
      const rack = rackOfLine(lines[index]!);
      if (rack) {
        return `[Empty ${rack} slot]`;
      }
    }
  }
  return undefined;
}

/**
 * 去掉装配正文里叫 `name` 的物品：装在槽位上的换成空槽，后面的装备才不会往前移；
 * 是弹药就只去掉弹药；正文里没有时返回 undefined
 */
function dropEftName(eft: string, name: string): string | undefined {
  const lines = eft.split(/\r?\n/);
  // 突变段三行一组，少一行就乱了，不在里面删
  const mutations = lines.findIndex((line) => /^\s*\[\d+\]/.test(line));
  const end = mutations < 0 ? lines.length : mutations;
  let found = false;
  const kept = lines.flatMap((line, index) => {
    if (index === 0 || index >= end) {
      return [line];
    }
    const core = line
      .trim()
      .replace(/\s*\[\d+\]$/, '')
      .replace(/\s*\/offline$/i, '')
      .replace(/\s+x\d+$/i, '');
    if (core === name || line.trim() === name || core.startsWith(`${name},`)) {
      found = true;
      const empty = /\s+x\d+$/i.test(line.trim()) ? undefined : emptySlotAt(lines, index);
      return empty ? [empty] : [];
    }
    const comma = core.lastIndexOf(',');
    if (comma > 0 && core.slice(comma + 1).trim() === name) {
      found = true;
      const at = line.lastIndexOf(name);
      return [line.slice(0, at).replace(/,\s*$/, '') + line.slice(at + name.length)];
    }
    return [line];
  });
  return found ? kept.join('\n') : undefined;
}

/**
 * 导入 EFT，认不出的物品跳过并列在 `skipped` 里，不让一行坏掉整套装配。
 * 舰船认不出时仍然报错。`[...]` 是其它语言写的空槽位，换成英文写法，不用告诉用户。
 */
export async function loadEftLenient(
  eft: string,
  getNames: () => Promise<Uint8Array>,
): Promise<{ fit: EsfFit; skipped: string[] }> {
  const skipped: string[] = [];
  let text = eft;
  for (;;) {
    try {
      return { fit: await loadEftAnyLanguage(text, getNames), skipped };
    } catch (error) {
      const name = /unknown type:?\s+(.+?)\s*$/i.exec(
        error instanceof Error ? error.message : String(error),
      )?.[1];
      const next = name && dropEftName(text, name);
      if (!name || !next) {
        throw error;
      }
      if (!/^\[.*\]$/.test(name)) {
        skipped.push(name);
      }
      text = next;
    }
  }
}

/**
 * 引擎读出的突变属性是 Map，而界面的保存、撤销历史和送去计算都走 JSON，Map 会变成空对象。
 * 导入时统一换成普通对象（引擎两种都认）。
 */
export const plainMutations = (fit: EsfFit): EsfFit => ({
  ...fit,
  items: fit.items.map((item) =>
    item.mutation?.attributes instanceof Map
      ? {
          ...item,
          mutation: {
            ...item.mutation,
            attributes: Object.fromEntries(item.mutation.attributes) as never,
          },
        }
      : item,
  ),
});

/** 测试专用：直接给 wasm 与 sde.dat 的字节 */
export async function initEngineFromBytes(wasm: Uint8Array, sde: Uint8Array): Promise<void> {
  if (initPromise) {
    return initPromise;
  }
  initPromise = (async () => {
    await wasmInit({ module_or_path: wasm });
    load_sde(sde);
  })();
  return initPromise;
}

export interface EsfConditions {
  damageProfile?: DamageProfile;
  reactiveHardener?: Environment['reactive_hardener'];
  security?: Environment['security'];
}

/** EFT → 引擎 Fit（只认英文物品名），按 all5/自定义技能与条件准备 */
export function buildFitFromEft(
  eft: string,
  skills: Record<number, number>,
  conditions: EsfConditions = {},
): EsfFit {
  const base = load_eft(eft);
  const environment: Environment = {};
  if (conditions.damageProfile) {
    environment.damage_profile = conditions.damageProfile;
  }
  if (conditions.reactiveHardener) {
    environment.reactive_hardener = conditions.reactiveHardener;
  }
  if (conditions.security) {
    environment.security = conditions.security;
  }

  return post_load({
    ...base,
    character: { ...(base.character ?? {}), skills },
    environment,
  });
}

/** 把无人机/舰载机全部放回舱里（post_load 会把默认放出的设成 active） */
export function resetDroneStates(fit: EsfFit): EsfFit {
  return {
    ...fit,
    items: fit.items.map((item) =>
      item.slot.type === 'drone_bay' ||
      item.slot.type === 'fighter_bay' ||
      item.slot.type === 'fighter_tube'
        ? { ...item, state: 'offline' }
        : item,
    ),
  };
}

/**
 * 把指定增效剂从引擎输入里彻底移除。
 *
 * 引擎对"状态为 offline 的增效剂"仍然会应用它的加成（实测 Ishtar 的 Synth Mindflood
 * 让电容量从 2576 变成 2730），所以"增效剂不生效"时必须移除这一条。
 */
export function removeBoosters(fit: EsfFit, typeIDs: number[]): EsfFit {
  return {
    ...fit,
    items: fit.items.filter(
      (item) => !(typeIDs.includes(item.type_id) && item.slot.type === 'booster'),
    ),
  };
}

/** 把指定数量的无人机从舱里改成已放出（引擎要求放出的和留在舱里的分开成两条） */
export function applyActiveDrones(
  fit: EsfFit,
  /** key：突变无人机的键（见 model.ts 的 droneKey），没有时按 typeID */
  active: { typeID: number; count: number; key?: string }[],
): EsfFit {
  if (active.length === 0) {
    return fit;
  }

  const items: FitItem[] = [];
  for (const item of fit.items) {
    const entry = active.find(
      (drone) => item.slot.type === 'drone_bay' && droneKey(item) === stackKey(drone),
    );
    if (!entry || entry.count <= 0) {
      items.push(item);
      continue;
    }

    const quantity = item.quantity ?? 1;
    const launched = Math.min(entry.count, quantity);
    items.push({ ...item, quantity: launched, state: 'active' });
    if (quantity > launched) {
      // 留在舱里的必须是 offline：引擎把 online 的无人机也算作放出
      items.push({ ...item, quantity: quantity - launched, state: 'offline' });
    }
    entry.count -= launched;
  }

  return { ...fit, items };
}

/** 把指定数量的舰载机从机库移到发射管；一个中队（最多 squadron 架）占一条 fighter_tube */
export function applyActiveFighters(
  fit: EsfFit,
  active: { typeID: number; count: number; squadron: number }[],
): EsfFit {
  if (active.length === 0) {
    return fit;
  }
  let tubeIndex = 0;
  const items: FitItem[] = [];
  for (const item of fit.items) {
    if (item.slot.type !== 'fighter_bay') {
      items.push(item);
      continue;
    }
    const entry = active.find((fighter) => fighter.typeID === item.type_id);
    if (!entry || entry.count <= 0) {
      items.push({ ...item, state: 'offline' });
      continue;
    }
    const quantity = item.quantity ?? 1;
    const launched = Math.min(entry.count, quantity);
    const squadron = Math.max(1, entry.squadron);
    for (let left = launched; left > 0; left -= squadron) {
      items.push({
        type_id: item.type_id,
        slot: { type: 'fighter_tube', index: tubeIndex++ },
        quantity: Math.min(squadron, left),
        state: 'active',
      });
    }
    if (quantity > launched) {
      items.push({ ...item, quantity: quantity - launched, state: 'offline' });
    }
    entry.count -= launched;
  }
  return { ...fit, items };
}

/** 给某个增效剂设置副作用（按 typeID 匹配） */
export function applyBoosterSideEffects(
  fit: EsfFit,
  sideEffects: { typeID: number; effects: number[] }[],
): EsfFit {
  if (sideEffects.length === 0) {
    return fit;
  }
  return {
    ...fit,
    items: fit.items.map((item) => {
      const entry = sideEffects.find(
        (sideEffect) => sideEffect.typeID === item.type_id && item.slot.type === 'booster',
      );
      return entry ? { ...item, state: 'active', booster_side_effects: entry.effects } : item;
    }),
  };
}

export function calculateFit(
  fit: EsfFit,
  options?: { validate?: boolean; sources?: boolean },
): Calculation {
  return calculate(fit, options ?? null);
}

export interface FitStats {
  shieldHp: number;
  armorHp: number;
  hullHp: number;
  ehp: { shield: number; armor: number; hull: number; total: number };
  resonance: {
    shield: DamageProfile;
    armor: DamageProfile;
    hull: DamageProfile;
  };
  maxSpeed: number;
  signatureRadius: number;
  maxTargetRange: number;
  scanResolution: number;
  scanStrength: number;
  sensorType: 'radar' | 'ladar' | 'magnetometric' | 'gravimetric';
  sensors: {
    radar: number;
    ladar: number;
    magnetometric: number;
    gravimetric: number;
  };
  maxTargets: number;
  mass: number;
  inertia: number;
  alignTime: number;
  capacitor: {
    capacity: number;
    rechargeRate: number;
    used: number;
    recharge: number;
    stable: number;
    depletesIn: number;
    delta: number;
  };
  cpuOutput: number;
  powerOutput: number;
  calibration: number;
  cpuUsed: number;
  powerUsed: number;
  calibrationUsed: number;
  repairs: {
    armorEffectiveRepairRate: number;
    shieldEffectiveRepairRate: number;
    hullEffectiveRepairRate: number;
    armor: { hp: number; ehp: number };
    shield: { hp: number; ehp: number };
    hull: { hp: number; ehp: number };
    passiveShield: { hp: number; ehp: number };
  };
  slots: {
    high: number;
    mid: number;
    low: number;
    rig: number;
    turret: number;
    launcher: number;
    fighterTubes: number;
    /** 建筑的服务槽；舰船是 0 */
    service?: number;
  };
  /** 只有 Upwell 建筑才有 */
  structure?: StructureStats;
  navigation: { warpSpeed: number };
  /** 开着的模块带来的限制（见 readRestrictions）；旧调用方可能没有 */
  restrictions?: FitRestrictions;
  /** 每个模块的数值列（列表模式用），键为 `${槽位}-${序号}`；旧调用方可能没有 */
  modules?: Record<string, ModuleColumns>;
  /** 舰船的热量属性（排槽位顺序用）；旧调用方可能没有 */
  heat?: ShipHeat;
  drones: { bandwidth: number; bandwidthUsed: number; bayCapacity: number; active: number };
  weaponDps: number;
  weaponVolley: number;
  droneDps: number;
  fighterDps: number;
  totalVolley: number;
  /** 计入换弹时间的 DPS（无人机不换弹，和 droneDps 相同） */
  withReload: { total: number; weapon: number; fighter: number };
}

/**
 * 模块开启时对自身的限制，按开着（激活 / 超载）的模块自己的属性判断：
 * 这些大多写在游戏代码里，引擎不会体现在舰船属性上（例如末日、诱导力场的跃迁限制）。
 */
export interface FitRestrictions {
  /** 无法跃迁（siegeModeWarpStatus，或舰船跃迁干扰状态 > 0） */
  warp: boolean;
  /** 无法停靠 */
  dock: boolean;
  /** 无法系留 */
  tether: boolean;
  /** 无法隐形（canCloak = 0：诱导、侦察连接器、末日等） */
  cloak: boolean;
  /** 无法接受远程协助 */
  assistance: boolean;
  /** 不受电子战影响 */
  ewarImmune: boolean;
  /** 末日武器开火后：无法跳跃、停靠、系留、隐形的秒数，和无法移动的秒数；没有末日武器时为 0 */
  afterFire: { noJumpOrCloak: number; immobile: number };
}

const RESTRICTION_ATTRIBUTES = {
  warpScrambleStatus: 104,
  siegeModeWarpStatus: 852,
  disallowAssistance: 854,
  disallowOffensiveModifiers: 872,
  disallowTethering: 2343,
  canCloak: 1163,
  /** 侦察连接器专有；舰船上小于 1 表示旗舰（开着时不能接受远程协助） */
  entosisAssistanceImpedanceMultiplier: 2754,
  disallowDocking: 2354,
  doomsdayNoJumpOrCloakDuration: 2427,
  doomsdayImmobilityDuration: 2428,
} as const;

export function readRestrictions(
  calculation: Calculation,
  shipOverrides?: Map<number, number>,
): FitRestrictions {
  const restrictions: FitRestrictions = {
    warp:
      (shipOverrides?.get(RESTRICTION_ATTRIBUTES.warpScrambleStatus) ??
        calculation.ship.attributes.get(RESTRICTION_ATTRIBUTES.warpScrambleStatus)?.value ??
        0) > 0,
    dock: false,
    tether: false,
    cloak: false,
    assistance: false,
    ewarImmune: false,
    afterFire: { noJumpOrCloak: 0, immobile: 0 },
  };
  for (const item of calculation.items) {
    if (item.state !== 'active' && item.state !== 'overload') {
      continue;
    }
    const value = (id: number) => item.attributes.get(id)?.value ?? 0;
    restrictions.warp ||= value(RESTRICTION_ATTRIBUTES.siegeModeWarpStatus) > 0;
    restrictions.dock ||= value(RESTRICTION_ATTRIBUTES.disallowDocking) > 0;
    restrictions.tether ||= value(RESTRICTION_ATTRIBUTES.disallowTethering) > 0;
    restrictions.cloak ||= item.attributes.get(RESTRICTION_ATTRIBUTES.canCloak)?.value === 0;
    // 侦察连接器：说明里写明开着时无法停靠，旗舰无法接受远程协助（SDE 没有对应的 disallow 属性）
    if (item.attributes.has(RESTRICTION_ATTRIBUTES.entosisAssistanceImpedanceMultiplier)) {
      restrictions.dock = true;
      restrictions.assistance ||=
        (calculation.ship.attributes.get(
          RESTRICTION_ATTRIBUTES.entosisAssistanceImpedanceMultiplier,
        )?.value ?? 1) < 1;
    }
    restrictions.assistance ||= value(RESTRICTION_ATTRIBUTES.disallowAssistance) > 0;
    restrictions.ewarImmune ||= value(RESTRICTION_ATTRIBUTES.disallowOffensiveModifiers) > 0;
    restrictions.afterFire.noJumpOrCloak = Math.max(
      restrictions.afterFire.noJumpOrCloak,
      value(RESTRICTION_ATTRIBUTES.doomsdayNoJumpOrCloakDuration) / 1000,
    );
    restrictions.afterFire.immobile = Math.max(
      restrictions.afterFire.immobile,
      value(RESTRICTION_ATTRIBUTES.doomsdayImmobilityDuration) / 1000,
    );
  }
  return restrictions;
}

/**
 * 舰船总 DPS 包含武器 + 已放出无人机 + 舰载机；武器部分 = 总数减去无人机和舰载机。
 * 引擎计入换弹的总数里，舰载机只算了主攻击，所以总数按各部分重新相加。
 */
function dpsStats(
  derived: (name: Parameters<typeof esfAttribute>[0]) => number,
  correction: DpsCorrection,
): Pick<
  FitStats,
  'weaponDps' | 'weaponVolley' | 'droneDps' | 'fighterDps' | 'totalVolley' | 'withReload'
> {
  const droneDps = derived('droneDamagePerSecond');
  const fighterDps = derived('fighterDamagePerSecond');
  const weaponDps = Math.max(
    0,
    derived('damagePerSecondWithoutReload') - droneDps - fighterDps + correction.dps,
  );
  const weaponWithReload = Math.max(
    0,
    derived('damagePerSecondWithReload') -
      droneDps -
      correction.fighterReloadFromEngine +
      correction.dpsWithReload,
  );
  const volley = derived('damageAlpha') + correction.volley;
  return {
    weaponDps,
    weaponVolley: volley,
    droneDps,
    fighterDps,
    totalVolley: volley,
    withReload: {
      total: weaponWithReload + droneDps + correction.fighterReload,
      weapon: weaponWithReload,
      fighter: correction.fighterReload,
    },
  };
}

/** 把 UI 的 0..1 比例归一化；全 0 返回 undefined（使用引擎默认）。 */
function normalizeProfile(profile?: DamageProfile): Required<DamageProfile> | undefined {
  if (!profile) {
    return undefined;
  }
  const values = {
    em: Math.max(0, profile.em ?? 0),
    thermal: Math.max(0, profile.thermal ?? 0),
    kinetic: Math.max(0, profile.kinetic ?? 0),
    explosive: Math.max(0, profile.explosive ?? 0),
  };
  const total = values.em + values.thermal + values.kinetic + values.explosive;
  if (total <= 0) {
    return undefined;
  }
  return {
    em: values.em / total,
    thermal: values.thermal / total,
    kinetic: values.kinetic / total,
    explosive: values.explosive / total,
  };
}

export function readStats(
  calculation: Calculation,
  damageProfile?: DamageProfile,
  /** 引擎 DPS 的补正（见 dpsCorrections.ts），由调用方按装配算好传入 */
  correction: DpsCorrection = NO_CORRECTION,
  /** 补正后的舰船属性（见 attributeCorrections.ts），优先于引擎的值 */
  shipOverrides?: Map<number, number>,
): FitStats {
  const attr = (id: number): number =>
    shipOverrides?.get(id) ?? calculation.ship.attributes.get(id)?.value ?? 0;
  const derived = (name: Parameters<typeof esfAttribute>[0]): number => attr(esfAttribute(name));

  const shieldEm = attr(ATTRIBUTES.shieldEmResonance);
  const sensors = {
    radar: attr(ATTRIBUTES.sensorStrengthRadar),
    ladar: attr(ATTRIBUTES.sensorStrengthLadar),
    magnetometric: attr(ATTRIBUTES.sensorStrengthMagnetometric),
    gravimetric: attr(ATTRIBUTES.sensorStrengthGravimetric),
  };
  const sensorType = (Object.entries(sensors).sort((a, b) => b[1] - a[1])[0]?.[0] ??
    'radar') as FitStats['sensorType'];

  const resonance = {
    shield: {
      em: shieldEm,
      thermal: attr(ATTRIBUTES.shieldThermalResonance),
      kinetic: attr(ATTRIBUTES.shieldKineticResonance),
      explosive: attr(ATTRIBUTES.shieldExplosiveResonance),
    },
    armor: {
      em: attr(ATTRIBUTES.armorEmResonance),
      thermal: attr(ATTRIBUTES.armorThermalResonance),
      kinetic: attr(ATTRIBUTES.armorKineticResonance),
      explosive: attr(ATTRIBUTES.armorExplosiveResonance),
    },
    hull: {
      em: attr(ATTRIBUTES.hullEmResonance),
      thermal: attr(ATTRIBUTES.hullThermalResonance),
      kinetic: attr(ATTRIBUTES.hullKineticResonance),
      explosive: attr(ATTRIBUTES.hullExplosiveResonance),
    },
  };
  const profile = normalizeProfile(damageProfile);
  const multiplier = (layer: keyof typeof resonance): number => {
    if (!profile) {
      return 1;
    }
    const values = resonance[layer];
    return Math.max(
      0.0001,
      profile.em * values.em +
        profile.thermal * values.thermal +
        profile.kinetic * values.kinetic +
        profile.explosive * values.explosive,
    );
  };
  const shieldHp = attr(ATTRIBUTES.shieldCapacity);
  const armorHp = attr(ATTRIBUTES.armorHP);
  const hullHp = attr(ATTRIBUTES.hp);
  const shieldMultiplier = multiplier('shield');
  const armorMultiplier = multiplier('armor');
  const hullMultiplier = multiplier('hull');
  const ehp = profile
    ? {
        shield: shieldHp / shieldMultiplier,
        armor: armorHp / armorMultiplier,
        hull: hullHp / hullMultiplier,
        total: shieldHp / shieldMultiplier + armorHp / armorMultiplier + hullHp / hullMultiplier,
      }
    : {
        shield: derived('shieldEhp'),
        armor: derived('armorEhp'),
        hull: derived('hullEhp'),
        total: derived('ehp'),
      };
  const armorRepair = derived('armorRepairRate');
  const shieldRepair = derived('shieldBoostRate');
  const hullRepair = derived('hullRepairRate');
  const passiveShield = derived('passiveShieldRechargeRate');

  return {
    shieldHp,
    armorHp,
    hullHp,
    ehp,
    resonance,
    maxSpeed: attr(ATTRIBUTES.maxVelocity),
    signatureRadius: attr(ATTRIBUTES.signatureRadius),
    maxTargetRange: attr(ATTRIBUTES.maxTargetRange),
    scanResolution: attr(ATTRIBUTES.scanResolution),
    scanStrength: Math.max(
      sensors.radar,
      sensors.ladar,
      sensors.magnetometric,
      sensors.gravimetric,
    ),
    sensorType,
    sensors,
    // 天象按百分比减少可锁定目标数时向上取整（和 PyFa 一致）
    maxTargets: Math.ceil(derived('maxTargets') - 1e-6),
    mass: attr(4),
    inertia: attr(ATTRIBUTES.agility),
    alignTime: derived('alignTime'),
    capacitor: {
      capacity: attr(ATTRIBUTES.capacitorCapacity),
      rechargeRate: attr(ATTRIBUTES.rechargeRate),
      used: derived('capacitorPeakLoad'),
      recharge: derived('capacitorPeakRecharge'),
      stable: derived('capacitorStablePercentage'),
      depletesIn: derived('capacitorDepletesIn'),
      delta: derived('capacitorPeakDelta'),
    },
    navigation: {
      warpSpeed: attr(ATTRIBUTES.warpSpeedMultiplier),
    },
    restrictions: readRestrictions(calculation, shipOverrides),
    drones: {
      bandwidth: attr(ATTRIBUTES.droneBandwidth),
      bandwidthUsed: attr(ATTRIBUTES.droneBandwidthUsed),
      bayCapacity: attr(ATTRIBUTES.droneBayCapacity),
      active: derived('droneActive'),
    },
    cpuOutput: attr(ATTRIBUTES.cpuOutput),
    powerOutput: attr(ATTRIBUTES.powerOutput),
    calibration: attr(ATTRIBUTES.calibration),
    cpuUsed: attr(ATTRIBUTES.cpuOutput) - derived('cpuFree'),
    powerUsed: attr(ATTRIBUTES.powerOutput) - derived('powerFree'),
    calibrationUsed: attr(ATTRIBUTES.calibration) - derived('upgradeFree'),
    repairs: {
      armorEffectiveRepairRate: profile
        ? armorRepair / armorMultiplier
        : derived('armorEffectiveRepairRate'),
      shieldEffectiveRepairRate: profile
        ? shieldRepair / shieldMultiplier
        : derived('shieldEffectiveBoostRate'),
      hullEffectiveRepairRate: profile
        ? hullRepair / hullMultiplier
        : derived('hullEffectiveRepairRate'),
      armor: {
        hp: armorRepair,
        ehp: profile ? armorRepair / armorMultiplier : derived('armorEffectiveRepairRate'),
      },
      shield: {
        hp: shieldRepair,
        ehp: profile ? shieldRepair / shieldMultiplier : derived('shieldEffectiveBoostRate'),
      },
      hull: {
        hp: hullRepair,
        ehp: profile ? hullRepair / hullMultiplier : derived('hullEffectiveRepairRate'),
      },
      passiveShield: {
        hp: passiveShield,
        ehp: profile
          ? passiveShield / shieldMultiplier
          : derived('passiveShieldEffectiveRechargeRate'),
      },
    },
    slots: {
      high: attr(ATTRIBUTES.hiSlots),
      mid: attr(ATTRIBUTES.medSlots),
      low: attr(ATTRIBUTES.lowSlots),
      rig: attr(ATTRIBUTES.rigSlots),
      turret: attr(ATTRIBUTES.turretSlots),
      launcher: attr(ATTRIBUTES.launcherSlots),
      fighterTubes: attr(2216),
      service: attr(2056),
    },
    ...dpsStats(derived, correction),
  };
}
