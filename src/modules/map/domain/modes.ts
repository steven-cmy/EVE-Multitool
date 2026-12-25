/**
 * 图下方的筛选栏：分组、顺序和选项照游戏里的新星图（2026-12 的客户端）。
 * 没有 coloring 的是能做但还没做的，菜单里置灰。
 *
 * 游戏里有、这里没放的：ESI 和 SDE 都没有数据。
 * - 矿石一组全部；
 * - 诱导力场、超新星风暴、赏金修正、干扰；太空中和停靠的平均人数；近 24 小时开工的工业任务；
 * - DED 报告、EDENCOM 堡垒、两种小胜星系、SARO 黑站；去过的星系。
 */
export interface ModeItem {
  id: string;
  /** 名称的 i18n 键 */
  label: string;
  coloring?: string;
  variant?: string;
}
export const MODE_GROUPS = [
  'corporation',
  'militia',
  'insurgency',
  'services',
  'planets',
  'space',
  'statistics',
  'industry',
  'conflict',
  'sovereignty',
  'personal',
] as const;
export type ModeGroupID = (typeof MODE_GROUPS)[number];

const planned = (id: string): ModeItem => ({ id, label: `map.planned.${id}` });
const item = (coloring: string, variant?: string, label?: string): ModeItem => ({
  id: variant ? `${coloring}:${variant}` : coloring,
  label: label ?? (variant ? `map.variant.${coloring}.${variant}` : `map.color.${coloring}`),
  coloring,
  variant,
});

/** 每组里先是游戏里的选项，后面是我们自己加的 */
export const MODES: Readonly<Record<ModeGroupID, readonly ModeItem[]>> = {
  corporation: ['members', 'offices', 'impounded', 'property', 'deliveries', 'wraps'].map(planned),
  militia: [
    item('factionWarfare', 'all'),
    item('factionWarfare', 'caldari', 'map.fw.caldari'),
    item('factionWarfare', 'minmatar', 'map.fw.minmatar'),
    item('factionWarfare', 'amarr', 'map.fw.amarr'),
    item('factionWarfare', 'gallente', 'map.fw.gallente'),
    planned('militiaShips1'),
    planned('militiaShips24'),
    item('warzone'),
  ],
  // ESI 没有；CCP 官网自己用的 /api/warzone/insurgency 有，但没有公开文档，要由后端转发
  insurgency: ['insurgencies', 'corruption', 'suppression'].map(planned),
  services: [
    'cloneBay',
    'manufacturing',
    'insurance',
    'science',
    'repair',
    'militiaOffice',
    'reprocessing',
    'securityOffice',
  ].map(planned),
  planets: [
    'temperate',
    'plasma',
    'gas',
    'ice',
    'oceanic',
    'lava',
    'barren',
    'storm',
    'shattered',
    'scorched',
  ].map((key) => item('planetTypes', key)),
  space: [planned('starColor'), item('security'), item('region'), item('stations')],
  statistics: [
    item('activity', 'jumps'),
    item('activity', 'ships'),
    item('activity', 'ships24'),
    item('activity', 'pods'),
    item('activity', 'pods24'),
    planned('npc24'),
    item('activity', 'npc'),
    item('kills'),
    item('killValue', '24'),
    item('killValue', '168'),
    item('killTrend'),
    item('entity'),
  ],
  industry: [
    'manufacturing',
    'researching_time_efficiency',
    'researching_material_efficiency',
    'copying',
    'invention',
    'reaction',
  ].map((key) => item('industry', key)),
  conflict: [item('incursions'), item('camps')],
  sovereignty: [
    item('sovereignty'),
    planned('standings'),
    item('factions'),
    item('sovDevelopment', 'strategic'),
    item('sovDevelopment', 'military'),
    item('sovDevelopment', 'industrial'),
    planned('sovChanges'),
    item('sovGain'),
    planned('sovLoss'),
    planned('skyhooks'),
    item('sovWindow'),
    item('sovCampaigns'),
  ],
  personal: [
    item('mine', 'assets'),
    planned('cargoIllegality'),
    planned('scanRange'),
    planned('fleet'),
    planned('agents'),
    item('mine', 'planets'),
    item('avoid'),
    item('mine', 'clones'),
    item('mine', 'location'),
    item('mine', 'assetValue'),
    item('mine', 'orders'),
    item('mine', 'jobs'),
    item('mine', 'contracts'),
  ],
};

/** 当前着色是哪一组的哪一项 */
export function modeOf(coloring: string, variant: string): { group: ModeGroupID; item: ModeItem } {
  for (const group of MODE_GROUPS) {
    const found = MODES[group].find(
      (row) => row.coloring === coloring && (!row.variant || row.variant === variant),
    );
    if (found) return { group, item: found };
  }
  return modeOf('security', '');
}
