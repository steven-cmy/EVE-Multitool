import type { OverviewProfile } from './profile';

/**
 * 总览文件末尾 userSettings 里的开关，对应游戏总览设置里的零散选项。
 * 客户端只写和默认值不同的项，没写的按默认值处理。
 */
export const OPTION_DEFAULTS = {
  targetCrosshair: true,
  showBiggestDamageDealers: true,
  showModuleHairlines: true,
  showInTargetRange: true,
  showCategoryInTargetRange_6: true,
  showCategoryInTargetRange_11: true,
  showCategoryInTargetRange_18: true,
  overviewBroadcastsToTop: false,
  useSmallColorTags: false,
  useSmallText: false,
  applyToStructures: true,
  applyToOtherObjects: false,
  hideCorpTicker: false,
} as const;

export type OptionKey = keyof typeof OPTION_DEFAULTS;

/** 按游戏里的归类分组；数字是物品分类编号：6 舰船、11 NPC、18 无人机 */
export const OPTION_GROUPS = [
  {
    id: 'targets',
    keys: [
      'targetCrosshair',
      'showBiggestDamageDealers',
      'showModuleHairlines',
      'showInTargetRange',
      'showCategoryInTargetRange_6',
      'showCategoryInTargetRange_11',
      'showCategoryInTargetRange_18',
    ],
  },
  { id: 'list', keys: ['overviewBroadcastsToTop', 'useSmallColorTags', 'useSmallText'] },
  { id: 'marks', keys: ['applyToStructures', 'applyToOtherObjects', 'hideCorpTicker'] },
] as const satisfies readonly { id: string; keys: readonly OptionKey[] }[];

/** 只在“显示距离内的图标”打开时有用的下级选项 */
export const isRangeCategory = (key: OptionKey): boolean =>
  key.startsWith('showCategoryInTargetRange_');

/** 旧客户端的“只对舰船和无人机生效”，后来拆成了 applyToStructures 和 applyToOtherObjects */
const LEGACY_SHIPS_ONLY = 'applyOnlyToShips';

const written = (profile: OverviewProfile, name: string) =>
  profile.userSettings.find(([key]) => key === name)?.[1];

export function optionOn(profile: OverviewProfile, key: OptionKey): boolean {
  const value = written(profile, key);
  if (value !== undefined && value !== null) return Boolean(value);
  if (key === 'applyToStructures' && written(profile, LEGACY_SHIPS_ONLY) === true) return false;
  return OPTION_DEFAULTS[key];
}

/** 和客户端导出的写法一致：等于默认值就不写，其余按名字排序 */
export function setOption(profile: OverviewProfile, key: OptionKey, on: boolean): void {
  if (optionOn(profile, key) === on) return;
  const rest = profile.userSettings.filter(
    ([name]) => name !== key && !(key === 'applyToStructures' && name === LEGACY_SHIPS_ONLY),
  );
  if (on !== OPTION_DEFAULTS[key]) {
    const at = rest.findIndex(([name]) => name !== null && name > key);
    rest.splice(at < 0 ? rest.length : at, 0, [key, on]);
  }
  profile.userSettings = rest;
}
