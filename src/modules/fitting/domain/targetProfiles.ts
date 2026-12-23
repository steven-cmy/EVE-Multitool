import type { DamageVector } from './engine/combat';

/**
 * 伤害图的预设目标：抗性（电磁、热能、动能、爆炸），歼灭者（burner）任务的目标另有速度、信号半径和舰船半径。
 * 数值取自 PyFa 内置的目标档案（eos/saveddata/targetProfile.py）。
 */

export type PresetLayer = 'shield' | 'armor' | 'hull';

export interface TargetPreset {
  key: string;
  resists: DamageVector;
  speed?: number;
  signature?: number;
  radius?: number;
  /** 显示名称的来源，见 DamageGraph.vue */
  label:
    | { kind: 'ideal' }
    | { kind: 'uniform'; percent: number }
    | { kind: 'ship'; layer: PresetLayer; race?: string; damageControl?: boolean }
    | { kind: 'npc'; faction: string }
    | { kind: 'type'; typeID: number };
}

export interface TargetPresetGroup {
  key: 'basic' | 't1' | 't2' | 'asteroid' | 'deadspace' | 'mission' | 'burnerTeam' | 'burner';
  presets: TargetPreset[];
}

const uniform = (percent: number): TargetPreset => {
  const value = percent / 100;
  return {
    key: `uniform${percent}`,
    resists: [value, value, value, value],
    label: { kind: 'uniform', percent },
  };
};
const ship = (
  key: string,
  layer: PresetLayer,
  resists: DamageVector,
  extra: { race?: string; damageControl?: boolean } = {},
): TargetPreset => ({ key, resists, label: { kind: 'ship', layer, ...extra } });
const npc = (area: string, faction: string, resists: DamageVector): TargetPreset => ({
  key: `${area}:${faction}`,
  resists,
  label: { kind: 'npc', faction },
});
const burner = (
  typeID: number,
  resists: DamageVector,
  speed: number,
  signature: number,
  radius: number,
): TargetPreset => ({
  key: `burner:${typeID}`,
  resists,
  speed,
  signature,
  radius,
  label: { kind: 'type', typeID },
});

export const TARGET_PRESET_GROUPS: readonly TargetPresetGroup[] = [
  {
    key: 'basic',
    presets: [
      { key: 'ideal', resists: [0, 0, 0, 0], label: { kind: 'ideal' } },
      uniform(25),
      uniform(50),
      uniform(75),
      uniform(90),
    ],
  },
  {
    key: 't1',
    presets: [
      ship('t1:shield', 'shield', [0, 0.2, 0.4, 0.5]),
      ship('t1:armor', 'armor', [0.5, 0.45, 0.25, 0.1]),
      ship('t1:hull', 'hull', [0.33, 0.33, 0.33, 0.33]),
      ship('t1dc:shield', 'shield', [0.125, 0.3, 0.475, 0.562], { damageControl: true }),
      ship('t1dc:armor', 'armor', [0.575, 0.532, 0.363, 0.235], { damageControl: true }),
      ship('t1dc:hull', 'hull', [0.598, 0.598, 0.598, 0.598], { damageControl: true }),
    ],
  },
  {
    key: 't2',
    presets: [
      ship('t2:amarr:shield', 'shield', [0, 0.2, 0.7, 0.875], { race: 'amarr' }),
      ship('t2:amarr:armor', 'armor', [0.5, 0.35, 0.625, 0.8], { race: 'amarr' }),
      ship('t2:caldari:shield', 'shield', [0.2, 0.84, 0.76, 0.6], { race: 'caldari' }),
      ship('t2:caldari:armor', 'armor', [0.5, 0.8625, 0.625, 0.1], { race: 'caldari' }),
      ship('t2:gallente:shield', 'shield', [0, 0.6, 0.85, 0.5], { race: 'gallente' }),
      ship('t2:gallente:armor', 'armor', [0.5, 0.675, 0.8375, 0.1], { race: 'gallente' }),
      ship('t2:minmatar:shield', 'shield', [0.75, 0.6, 0.4, 0.5], { race: 'minmatar' }),
      ship('t2:minmatar:armor', 'armor', [0.9, 0.675, 0.25, 0.1], { race: 'minmatar' }),
    ],
  },
  {
    key: 'asteroid',
    presets: [
      npc('asteroid', 'angel', [0.54, 0.42, 0.37, 0.32]),
      npc('asteroid', 'bloodRaiders', [0.34, 0.39, 0.45, 0.52]),
      npc('asteroid', 'guristas', [0.55, 0.35, 0.3, 0.48]),
      npc('asteroid', 'rogueDrones', [0.35, 0.38, 0.44, 0.49]),
      npc('asteroid', 'sansha', [0.35, 0.4, 0.47, 0.53]),
      npc('asteroid', 'serpentis', [0.49, 0.38, 0.29, 0.51]),
    ],
  },
  {
    key: 'deadspace',
    presets: [
      npc('deadspace', 'angel', [0.59, 0.48, 0.4, 0.32]),
      npc('deadspace', 'bloodRaiders', [0.31, 0.39, 0.47, 0.56]),
      npc('deadspace', 'guristas', [0.57, 0.39, 0.31, 0.5]),
      npc('deadspace', 'rogueDrones', [0.42, 0.42, 0.47, 0.49]),
      npc('deadspace', 'sansha', [0.31, 0.39, 0.47, 0.56]),
      npc('deadspace', 'serpentis', [0.49, 0.38, 0.29, 0.56]),
    ],
  },
  {
    key: 'mission',
    presets: [
      npc('mission', 'amarr', [0.34, 0.38, 0.42, 0.46]),
      npc('mission', 'caldari', [0.51, 0.38, 0.3, 0.51]),
      npc('mission', 'concord', [0.47, 0.46, 0.47, 0.47]),
      npc('mission', 'gallente', [0.51, 0.38, 0.31, 0.52]),
      npc('mission', 'khanid', [0.51, 0.42, 0.36, 0.4]),
      npc('mission', 'minmatar', [0.51, 0.46, 0.41, 0.35]),
      npc('mission', 'mordu', [0.32, 0.48, 0.4, 0.62]),
      npc('mission', 'sleepers', [0.61, 0.61, 0.61, 0.61]),
    ],
  },
  {
    key: 'burnerTeam',
    presets: [
      burner(12044, [0.575, 0.724, 0.862, 0.235], 1020, 37, 39),
      burner(592, [0.681, 0.586, 0.522, 0.49], 870, 30, 35),
      burner(11379, [0.3, 0.86, 0.79, 0.65], 1122, 48, 39),
      burner(582, [0.344, 0.475, 0.606, 0.672], 1016, 45, 27),
      burner(11400, [0.781, 0.65, 0.475, 0.563], 1400, 42, 31),
      burner(599, [0.344, 0.475, 0.606, 0.672], 1174, 39, 31),
      burner(11365, [0.66, 0.558, 0.745, 0.864], 1050, 37, 40),
      burner(590, [0.681, 0.586, 0.522, 0.49], 920, 29, 20.5),
    ],
  },
  {
    key: 'burner',
    presets: [
      burner(17926, [0.795, 0.734, 0.693, 0.672], 900, 18, 20.5),
      burner(17932, [0.351, 0.481, 0.611, 0.676], 2100, 11, 25),
      burner(17928, [0.685, 0.59, 0.59, 0.433], 1200, 18, 25),
      burner(17924, [0.351, 0.481, 0.611, 0.676], 4750, 30, 59),
      burner(17930, [0.475, 0.58, 0.685, 0.738], 360, 70, 39),
      burner(17922, [0.8, 0.76, 0.68, 0.7], 500, 120, 137),
      burner(11190, [0.575, 0.448, 0.522, 0.66], 500, 50, 39),
      burner(4308, [0.681, 0.586, 0.586, 0.426], 150, 125, 266),
    ],
  },
];

export const TARGET_PRESETS: ReadonlyMap<string, TargetPreset> = new Map(
  TARGET_PRESET_GROUPS.flatMap((group) => group.presets.map((preset) => [preset.key, preset])),
);
