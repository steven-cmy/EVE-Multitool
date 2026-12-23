import { optionOn } from './options';
import { eveColorToCss } from '@/shared/eve-html/parse';
import { appearanceKey, enabledOf, fullOrder, labelsInOrder, priorityOf } from './edit';
import {
  BRACKET_SHOW_ALL,
  COLUMNS,
  LINE_BREAK,
  type AppearanceKind,
  type OverviewPreset,
  type OverviewProfile,
  type OverviewTab,
  type Rgb,
  type ShipLabel,
} from './profile';
import type { SampleKind, SampleObject } from './samples';
import { DEFAULT_BLINKS, fallbackColor, STATE_COLORS } from './states';

export type Verdict = 'shown' | 'rescued' | 'type' | 'state';

/**
 * 一个对象在预设下显不显示、为什么：
 * 先看类型有没有勾选，再看状态；“总是显示”压过“隐藏”，但不会让没勾选的类型出现。
 */
export function judge(object: Pick<SampleObject, 'groupID' | 'states'>, preset: OverviewPreset) {
  if (!preset.groups.includes(object.groupID)) return 'type' satisfies Verdict;
  const hidden = object.states.some((state) => preset.filteredStates.includes(state));
  if (!hidden) return 'shown' satisfies Verdict;
  return object.states.some((state) => preset.alwaysShownStates.includes(state))
    ? ('rescued' satisfies Verdict)
    : ('state' satisfies Verdict);
}

export interface Target {
  /** all：不过滤；preset：按预设；unknown：客户端内置预设，内容不在文件里 */
  kind: 'all' | 'preset' | 'unknown';
  preset?: OverviewPreset;
}

export function targetOf(profile: OverviewProfile, name: string | null): Target {
  if (name === BRACKET_SHOW_ALL) return { kind: 'all' };
  const preset = profile.presets.find((item) => item.name === name);
  return preset ? { kind: 'preset', preset } : { kind: 'unknown' };
}

export const judgeTarget = (object: SampleObject, target: Target): Verdict =>
  target.preset ? judge(object, target.preset) : 'shown';

export const rgbToHex = (color: Rgb): string =>
  `#${color
    .map((part) =>
      Math.round(Math.min(1, Math.max(0, part)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** 保留四位小数，来回转换后仍是同一个颜色 */
export const hexToRgb = (hex: string): Rgb | null => {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!match) return null;
  const part = (index: number) => Math.round((parseInt(match[index]!, 16) / 255) * 1e4) / 1e4;
  return [part(1), part(2), part(3)];
};

/** 色标和背景总是用在舰船和无人机上；建筑和其他对象由“其他选项”里的开关决定 */
export function takesMark(profile: OverviewProfile, kind: SampleKind): boolean {
  if (kind === 'structure') return optionOn(profile, 'applyToStructures');
  return kind !== 'other' || optionOn(profile, 'applyToOtherObjects');
}

/** 背景在游戏里比色标暗：颜色压到 75%，再以 60% 不透明度铺在行上 */
export const backgroundCss = (hex: string): string => {
  const rgb = hexToRgb(hex) ?? [0, 0, 0];
  return `rgb(${rgb.map((part) => Math.round(part * 0.75 * 255)).join(' ')} / 60%)`;
};

export interface Mark {
  state: number;
  color: string;
  blink: boolean;
}

export const colorOf = (profile: OverviewProfile, kind: AppearanceKind, state: number): string => {
  const name = profile.colors[appearanceKey(kind, state)];
  if (name === undefined) return fallbackColor(state);
  return STATE_COLORS[name] ?? eveColorToCss(name) ?? fallbackColor(state);
};

export const blinks = (profile: OverviewProfile, kind: AppearanceKind, state: number): boolean => {
  const key = appearanceKey(kind, state);
  return profile.blinks[key] ?? DEFAULT_BLINKS.has(key);
};

/** 按优先级从上往下，第一个启用且符合的状态决定色标或背景 */
export function markOf(
  profile: OverviewProfile,
  kind: AppearanceKind,
  states: readonly number[],
): Mark | undefined {
  const enabled = enabledOf(profile, kind);
  const state = priorityOf(profile, kind).find((id) => states.includes(id) && enabled.includes(id));
  if (state === undefined) return undefined;
  return {
    state,
    color: colorOf(profile, kind, state),
    blink: blinks(profile, kind, state),
  };
}

/** 标签页实际显示的列（从左到右） */
export function visibleColumns(profile: OverviewProfile, tab?: OverviewTab): string[] {
  const shown = tab?.columns ?? profile.columns;
  return fullOrder(tab?.columnOrder ?? profile.columnOrder, COLUMNS).filter((column) =>
    shown.includes(column),
  );
}

const labelValue = (type: string | null, object: SampleObject, typeName: string) => {
  switch (type) {
    case 'pilot name':
      return displayName(object, typeName);
    case 'corporation':
      return object.corporation;
    case 'alliance':
      return object.alliance;
    case 'ship name':
      return object.shipName;
    case 'ship type':
      return typeName;
    case null:
      return '';
    default:
      return undefined;
  }
};

const wrap = (label: ShipLabel, body: string) => {
  let out = body;
  if (label.underline) out = `<u>${out}</u>`;
  if (label.italic) out = `<i>${out}</i>`;
  if (label.bold) out = `<b>${out}</b>`;
  if (label.color) out = `<color=0xff${rgbToHex(label.color).slice(1)}>${out}</color>`;
  if (label.fontSize) out = `<fontsize=${label.fontSize}>${out}</fontsize>`;
  return out;
};

/** 总览的名称列和目标栏用的名字：舰船是驾驶员，建筑和天体是自己的名字，其他是类型名 */
export const displayName = (object: SampleObject, typeName: string): string =>
  object.pilot ?? object.shipName ?? typeName;

/**
 * 太空里 bracket 旁边的文字（EVE 标记文本）。建筑和舰船一样按“舰船文字”设置显示，
 * 驾驶员那一段是建筑的名字。后面跟着停靠人数和距离，沿用文字里没有关闭的样式。
 */
export function bracketLabel(
  profile: OverviewProfile,
  object: SampleObject,
  typeName: string,
): string {
  const labelled = object.pilot !== undefined || object.kind === 'structure';
  return [
    labelled ? shipLabelMarkup(profile, object, typeName) : displayName(object, typeName),
    ...(object.structure?.docked === undefined ? [] : [`[${object.structure.docked}]`]),
    formatDistance(object.distance),
  ].join(' ');
}

/** “舰船文字”设置拼出来的文字；没有对应内容的段（比如没有联盟）整段跳过 */
export function shipLabelMarkup(
  profile: OverviewProfile,
  object: SampleObject,
  typeName: string,
): string {
  const hideCorporation = optionOn(profile, 'hideCorpTicker');
  return labelsInOrder(profile)
    .map((label) => {
      const { type } = label;
      if (type === LINE_BREAK) return '\n';
      // “驾驶员有联盟时不显示军团简称”
      if (type === 'corporation' && object.alliance && hideCorporation) return '';
      const value = labelValue(type, object, typeName);
      if (!label.shown || value === undefined) return '';
      return wrap(label, `${label.pre ?? ''}${value}${label.post ?? ''}`);
    })
    .join('');
}

/** 去掉 EVE 标记，只留文字（下拉框、提示里用） */
export const plainText = (markup: string): string =>
  markup.replace(/<\/?[a-z][^>]*>/gi, '').trim() || markup;

const AU = 149597870700;

/** 角速度（度/秒）；游戏里显示两位小数 */
export const angularVelocity = (object: SampleObject): number | undefined =>
  object.transversal === undefined
    ? undefined
    : ((object.transversal / Math.max(1, object.distance)) * 180) / Math.PI;

export function formatDistance(meters: number): string {
  if (meters < 10_000) return `${Math.round(meters).toLocaleString('en-US')} m`;
  if (meters < AU / 100) return `${Math.round(meters / 1000).toLocaleString('en-US')} km`;
  return `${(meters / AU).toFixed(1)} AU`;
}

/** 标记文本里写死的颜色，按出现顺序（`<color=0xFFf39c12>`）；很多配置把颜色写在前后缀里 */
const COLOR_TAG = /(<color\s*=\s*["']?)(0x|#)([0-9a-f]{8}|[0-9a-f]{6})(?![0-9a-f])/gi;

export const markupColors = (markup: string): string[] =>
  [...markup.matchAll(COLOR_TAG)].map((match) => `#${match[3]!.slice(-6).toLowerCase()}`);

/** 换掉第 n 个颜色，透明度和其余文字不动 */
export function replaceMarkupColor(markup: string, index: number, hex: string): string {
  let n = 0;
  return markup.replace(COLOR_TAG, (all, head: string, prefix: string, digits: string) =>
    n++ === index ? `${head}${prefix}${digits.slice(0, -6)}${hex.slice(1, 7)}` : all,
  );
}
