import { eveColorToCss } from '@/shared/eve-html/parse';
import { appearanceKey, enabledOf, fullOrder, orderOf } from './edit';
import {
  BRACKET_SHOW_ALL,
  COLUMNS,
  type AppearanceKind,
  type OverviewPreset,
  type OverviewProfile,
  type OverviewTab,
  type Rgb,
  type ShipLabel,
} from './profile';
import { fallbackColor, STATE_COLORS } from './states';

export type BracketShape =
  | 'ship'
  | 'capital'
  | 'pod'
  | 'drone'
  | 'npc'
  | 'wreck'
  | 'gate'
  | 'station'
  | 'structure'
  | 'planet'
  | 'rock'
  | 'beacon';

/** 预览用的假想对象：类型是真实的，驾驶员和军团是编的 */
export interface SampleObject {
  id: string;
  typeID: number;
  groupID: number;
  shape: BracketShape;
  states: number[];
  /** 驾驶员；没有驾驶员的对象显示类型名 */
  pilot?: string;
  shipName?: string;
  corporation?: string;
  alliance?: string;
  tag?: string;
  /** 米 */
  distance: number;
  /** 米/秒：总速度、径向、横向 */
  velocity?: number;
  radial?: number;
  transversal?: number;
  size: number;
  /** 太空画面里的位置（百分比） */
  x: number;
  y: number;
}

export const SAMPLES: readonly SampleObject[] = [
  {
    id: 'fleet',
    typeID: 11987,
    groupID: 832,
    shape: 'ship',
    states: [11, 12, 14],
    pilot: 'Ada Voss',
    shipName: 'Lifeline',
    corporation: 'HOME',
    alliance: 'ALLY',
    distance: 4200,
    velocity: 212,
    radial: -8,
    transversal: 211,
    size: 260,
    x: 22,
    y: 62,
  },
  {
    id: 'corp',
    typeID: 12015,
    groupID: 358,
    shape: 'ship',
    states: [12, 14],
    pilot: 'Bran Okoye',
    shipName: 'Second Shift',
    corporation: 'HOME',
    alliance: 'ALLY',
    distance: 11800,
    velocity: 640,
    radial: 120,
    transversal: 628,
    size: 270,
    x: 36,
    y: 76,
  },
  {
    id: 'blue',
    typeID: 17720,
    groupID: 26,
    shape: 'ship',
    states: [16],
    pilot: 'Cato Lindqvist',
    shipName: 'Tailwind',
    corporation: 'PALS',
    alliance: 'FRND',
    distance: 26000,
    velocity: 1480,
    radial: -310,
    transversal: 1447,
    size: 250,
    x: 13,
    y: 34,
  },
  {
    id: 'war',
    typeID: 587,
    groupID: 25,
    shape: 'ship',
    states: [13, 19],
    pilot: 'Dax Mercer',
    shipName: 'Knife',
    corporation: 'WAR',
    alliance: 'FOES',
    tag: '1',
    distance: 18400,
    velocity: 2350,
    radial: -1900,
    transversal: 1383,
    size: 35,
    x: 62,
    y: 28,
  },
  {
    id: 'criminal',
    typeID: 601,
    groupID: 237,
    shape: 'ship',
    states: [51, 9, 48],
    pilot: 'Edda Quill',
    shipName: 'Oops',
    corporation: 'SOLO',
    distance: 7300,
    velocity: 0,
    radial: 0,
    transversal: 0,
    size: 30,
    x: 48,
    y: 55,
  },
  {
    id: 'suspect',
    typeID: 28606,
    groupID: 941,
    shape: 'ship',
    states: [50, 48],
    pilot: 'Finn Arroyo',
    shipName: 'Heavy Bag',
    corporation: 'ROCK',
    distance: 9100,
    velocity: 74,
    radial: 20,
    transversal: 71,
    size: 800,
    x: 73,
    y: 72,
  },
  {
    id: 'neutral',
    typeID: 670,
    groupID: 29,
    shape: 'pod',
    states: [48, 10],
    pilot: 'Gwen Tarrant',
    shipName: "Gwen Tarrant's Capsule",
    corporation: 'NEWB',
    distance: 15200,
    velocity: 150,
    radial: 150,
    transversal: 0,
    size: 25,
    x: 84,
    y: 46,
  },
  {
    id: 'dread',
    typeID: 19722,
    groupID: 485,
    shape: 'capital',
    states: [19],
    pilot: 'Hale Sorokin',
    shipName: 'Anvil',
    corporation: 'WAR',
    alliance: 'FOES',
    tag: 'A',
    distance: 41000,
    velocity: 0,
    radial: 0,
    transversal: 0,
    size: 2870,
    x: 71,
    y: 13,
  },
  {
    id: 'drone',
    typeID: 2185,
    groupID: 100,
    shape: 'drone',
    states: [13],
    distance: 3100,
    velocity: 1310,
    radial: -200,
    transversal: 1295,
    size: 25,
    x: 42,
    y: 40,
  },
  {
    id: 'npc',
    typeID: 2384,
    groupID: 562,
    shape: 'npc',
    states: [],
    distance: 22600,
    velocity: 410,
    radial: 60,
    transversal: 405,
    size: 45,
    x: 90,
    y: 24,
  },
  {
    id: 'wreck',
    typeID: 26468,
    groupID: 186,
    shape: 'wreck',
    states: [],
    distance: 13500,
    size: 70,
    x: 56,
    y: 86,
  },
  {
    id: 'emptyWreck',
    typeID: 26468,
    groupID: 186,
    shape: 'wreck',
    states: [36, 37],
    distance: 16900,
    size: 70,
    x: 90,
    y: 88,
  },
  {
    id: 'gate',
    typeID: 16,
    groupID: 10,
    shape: 'gate',
    states: [],
    distance: 58000,
    size: 15000,
    x: 28,
    y: 12,
  },
  {
    id: 'station',
    typeID: 54,
    groupID: 15,
    shape: 'station',
    states: [],
    distance: 74000000,
    size: 22000,
    x: 8,
    y: 14,
  },
  {
    id: 'citadel',
    typeID: 35832,
    groupID: 1657,
    shape: 'structure',
    states: [12, 14],
    distance: 132000,
    size: 24000,
    x: 43,
    y: 10,
  },
  {
    id: 'rock',
    typeID: 1230,
    groupID: 462,
    shape: 'rock',
    states: [],
    distance: 8800,
    size: 1400,
    x: 7,
    y: 84,
  },
  {
    id: 'planet',
    typeID: 11,
    groupID: 7,
    shape: 'planet',
    states: [],
    distance: 9400000000,
    size: 6100000,
    x: 93,
    y: 64,
  },
];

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

/** 按优先级从上往下，第一个启用且符合的状态决定色标或背景 */
export function markOf(
  profile: OverviewProfile,
  kind: AppearanceKind,
  states: readonly number[],
): Mark | undefined {
  const enabled = enabledOf(profile, kind);
  const state = orderOf(profile, kind).find((id) => states.includes(id) && enabled.includes(id));
  if (state === undefined) return undefined;
  return {
    state,
    color: colorOf(profile, kind, state),
    blink: profile.blinks[appearanceKey(kind, state)] ?? false,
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
      return object.pilot;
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

/** 太空里舰船旁边的文字（EVE 标记文本）；没有对应内容的段（比如没有联盟）整段跳过 */
export function shipLabelMarkup(
  profile: OverviewProfile,
  object: SampleObject,
  typeName: string,
): string {
  return profile.shipLabelOrder
    .map((type) => {
      if (type === 'linebreak') return '\n';
      const label = profile.shipLabels.find((item) => item.type === type);
      const value = labelValue(type, object, typeName);
      if (!label?.shown || value === undefined) return '';
      return wrap(label, `${label.pre ?? ''}${value}${label.post ?? ''}`);
    })
    .join('');
}

/** 去掉 EVE 标记，只留文字（下拉框、提示里用） */
export const plainText = (markup: string): string =>
  markup.replace(/<\/?[a-z][^>]*>/gi, '').trim() || markup;

const AU = 149597870700;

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
