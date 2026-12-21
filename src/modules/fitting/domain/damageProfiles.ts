/** 伤害类型预设；数组顺序一律是 电磁 / 热能 / 动能 / 爆炸 */
export type DamageShares = readonly [number, number, number, number];

export type AmmoKind = 'hybrid' | 'laser' | 'projectile' | 'missile';

export interface AmmoProfile {
  kind: AmmoKind;
  typeID: number;
  /** 名称还没从 SDE 读到时显示 */
  name: string;
  damage: DamageShares;
}

export const SINGLE_DAMAGE = ['em', 'thermal', 'kinetic', 'explosive'] as const;

/** NPC 造成的伤害占比，取自 Pyfa 内置的伤害模式（小行星带海盗、任务势力） */
export const NPC_PROFILES: Record<string, DamageShares> = {
  angel: [1838, 562, 2215, 3838],
  bloodRaiders: [5067, 4214, 0, 0],
  guristas: [0, 1828, 7413, 0],
  sansha: [5586, 4112, 0, 0],
  serpentis: [0, 5373, 4813, 0],
  rogueDrones: [394, 666, 1090, 1687],
  triglavian: [0, 615, 0, 385],
  drifters: [250, 250, 250, 250],
  sleepers: [1472, 1472, 1384, 1384],
  mordu: [25, 262, 625, 0],
  thukker: [0, 52, 10, 79],
  amarr: [4464, 3546, 97, 0],
  caldari: [0, 2139, 4867, 0],
  gallente: [9, 3712, 2758, 0],
  minmatar: [1024, 388, 1655, 4285],
  khanid: [612, 483, 43, 6],
  concord: [336, 134, 212, 412],
};

const ammo = (kind: AmmoKind, typeID: number, name: string, damage: DamageShares) => ({
  kind,
  typeID,
  name,
  damage,
});

/** 常见弹药的伤害（中型，各尺寸比例相同；导弹取重型），数值来自 SDE 属性 114/118/117/116 */
export const AMMO_PROFILES: readonly AmmoProfile[] = [
  ammo('hybrid', 230, 'Antimatter Charge M', [0, 10, 14, 0]),
  ammo('hybrid', 229, 'Plutonium Charge M', [0, 10, 12, 0]),
  ammo('hybrid', 223, 'Iron Charge M', [0, 4, 6, 0]),
  ammo('hybrid', 12789, 'Void M', [0, 17.7, 17.7, 0]),
  ammo('hybrid', 12785, 'Null M', [0, 12, 10, 0]),
  ammo('hybrid', 12801, 'Javelin M', [0, 16, 12, 0]),
  ammo('hybrid', 12805, 'Spike M', [0, 8, 8, 0]),
  ammo('laser', 254, 'Multifrequency M', [14, 10, 0, 0]),
  ammo('laser', 253, 'Gamma M', [14, 8, 0, 0]),
  ammo('laser', 250, 'Standard M', [10, 6, 0, 0]),
  ammo('laser', 247, 'Radio M', [10, 0, 0, 0]),
  ammo('laser', 12814, 'Conflagration M', [17.7, 17.7, 0, 0]),
  ammo('laser', 12818, 'Scorch M', [18, 4, 0, 0]),
  ammo('laser', 12826, 'Gleam M', [14, 14, 0, 0]),
  ammo('laser', 12822, 'Aurora M', [10, 6, 0, 0]),
  ammo('projectile', 193, 'EMP M', [18, 0, 2, 4]),
  ammo('projectile', 192, 'Phased Plasma M', [0, 20, 4, 0]),
  ammo('projectile', 191, 'Fusion M', [0, 0, 4, 20]),
  ammo('projectile', 190, 'Titanium Sabot M', [0, 0, 12, 4]),
  ammo('projectile', 189, 'Depleted Uranium M', [0, 6, 4, 6]),
  ammo('projectile', 188, 'Proton M', [6, 0, 4, 0]),
  ammo('projectile', 187, 'Nuclear M', [0, 0, 2, 8]),
  ammo('projectile', 186, 'Carbonized Lead M', [0, 0, 8, 2]),
  ammo('projectile', 12777, 'Hail M', [0, 0, 7.6, 27.8]),
  ammo('projectile', 12773, 'Barrage M', [0, 0, 10, 12]),
  ammo('projectile', 12767, 'Quake M', [0, 0, 10, 18]),
  ammo('projectile', 12771, 'Tremor M', [0, 0, 6, 10]),
  ammo('missile', 207, 'Mjolnir Heavy Missile', [1, 0, 0, 0]),
  ammo('missile', 208, 'Inferno Heavy Missile', [0, 1, 0, 0]),
  ammo('missile', 209, 'Scourge Heavy Missile', [0, 0, 1, 0]),
  ammo('missile', 206, 'Nova Heavy Missile', [0, 0, 0, 1]),
];

/** 归一成总和为 1 的占比 */
const toRecord = (shares: DamageShares): Record<string, number> => {
  const total = shares.reduce((sum, value) => sum + value, 0);
  return Object.fromEntries(SINGLE_DAMAGE.map((key, index) => [key, shares[index]! / total]));
};

/** 预设键 → 占比；键为 uniform、单一类型、npc:<势力> 或 ammo:<typeID> */
export const DAMAGE_PRESETS: Record<string, Record<string, number>> = Object.fromEntries(
  (
    [
      ['uniform', [1, 1, 1, 1]],
      ...SINGLE_DAMAGE.map((key, index) => [
        key,
        SINGLE_DAMAGE.map((_, other) => (other === index ? 1 : 0)),
      ]),
      ...Object.entries(NPC_PROFILES).map(([key, shares]) => [`npc:${key}`, shares]),
      ...AMMO_PROFILES.map((entry) => [`ammo:${entry.typeID}`, entry.damage]),
    ] as [string, DamageShares][]
  ).map(([key, shares]) => [key, toRecord(shares)]),
);
