import { Document, isSeq, parse, Scalar, type YAMLSeq } from 'yaml';

/**
 * 客户端导出的总览配置（YAML）⇄ 编辑用的模型。
 *
 * 客户端把字典写成 `[键, 值]` 的列表。认识的字段转成普通对象，
 * 不认识的字段原样留在 `extra` 里，导出时写回去，不丢数据。
 */

/** 客户端用这个值表示“显示全部 bracket”，不是预设名 */
export const BRACKET_SHOW_ALL = '_BracketFilterShowAll';

/** 官方说明：总览最多 20 个标签页 */
export const MAX_TABS = 20;

export const COLUMNS = [
  'ICON',
  'TAG',
  'DISTANCE',
  'NAME',
  'TYPE',
  'ALLIANCE',
  'CORPORATION',
  'FACTION',
  'MILITIA',
  'SIZE',
  'VELOCITY',
  'RADIALVELOCITY',
  'TRANSVERSALVELOCITY',
  'ANGULARVELOCITY',
] as const;

type Pair = [string | null, unknown];
export type Rgb = [number, number, number];

export interface OverviewPreset {
  name: string;
  groups: number[];
  filteredStates: number[];
  alwaysShownStates: number[];
  extra: Pair[];
}

export interface OverviewTab {
  name: string;
  /** 0–1 的三个小数；null = 不着色；不写 = 旧文件里没有这个字段 */
  color?: Rgb | null;
  overview: string | null;
  bracket: string | null;
  /** 只属于本标签页的列；不写表示跟随全局 */
  columns?: string[];
  columnOrder?: string[];
  extra: Pair[];
}

export interface ShipLabel {
  /** 客户端里有一段的键就是 null：只显示前后缀的固定文字 */
  type: string | null;
  pre: string | null;
  post: string | null;
  shown: boolean;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fontSize: number | null;
  color: Rgb | null;
  /** 读进来时的原始字段；没改过的字段按原样写回 */
  raw: Pair[];
}

/** 客户端的“换行”段：没有前后缀和开关，一个文件里最多一个 */
export const LINE_BREAK = 'linebreak';

export type AppearanceKind = 'flag' | 'background';

export interface OverviewProfile {
  flagOrder: number[];
  flagStates: number[];
  backgroundOrder: number[];
  backgroundStates: number[];
  /** 键是 `flag_13`、`background_44` 这种形式 */
  blinks: Record<string, boolean>;
  colors: Record<string, string>;
  columnOrder: string[];
  columns: string[];
  presets: OverviewPreset[];
  tabs: OverviewTab[];
  shipLabelOrder: (string | null)[];
  shipLabels: ShipLabel[];
  userSettings: Pair[];
  /** 不认识的顶层字段 */
  extra: Record<string, unknown>;
  /** 文件里本来没有的字段；仍为空时导出也不写，免得导入时清掉客户端已有的设置 */
  absent: string[];
}

export type OverviewErrorCode = 'syntax' | 'notOverview' | 'section';

export class OverviewError extends Error {
  readonly code: OverviewErrorCode;
  readonly detail: string;
  constructor(code: OverviewErrorCode, detail = '') {
    super(`${code}: ${detail}`);
    this.code = code;
    this.detail = detail;
  }
}

const SECTIONS = [
  'backgroundOrder',
  'backgroundStates',
  'columnOrder',
  'flagOrder',
  'flagStates',
  'overviewColumns',
  'presets',
  'shipLabelOrder',
  'shipLabels',
  'stateBlinks',
  'stateColorsNameList',
  'tabSetup',
  'userSettings',
] as const;
type Section = (typeof SECTIONS)[number];

const fail = (section: string): never => {
  throw new OverviewError('section', section);
};

const list = (value: unknown, section: string): unknown[] => {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : fail(section);
};

const ints = (value: unknown, section: string): number[] =>
  list(value, section)
    .filter((item) => item !== null)
    .map((item) => (Number.isInteger(item) ? (item as number) : fail(section)));

const strings = (value: unknown, section: string): string[] =>
  list(value, section).map((item) => (typeof item === 'string' ? item : fail(section)));

const pairs = (value: unknown, section: string): [unknown, unknown][] =>
  list(value, section).map((item) =>
    Array.isArray(item) && item.length === 2 ? (item as [unknown, unknown]) : fail(section),
  );

/** 名称没加引号又长得像数字时，YAML 会读成数字；转回文字 */
const text = (value: unknown, section: string): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fail(section);
};
const textOrNull = (value: unknown, section: string) =>
  value === null || value === undefined ? null : text(value, section);

const rgb = (value: unknown, section: string): Rgb | null => {
  if (value === null || value === undefined) return null;
  // 旧文件可能带第四个透明度分量，只取前三个
  if (Array.isArray(value) && value.length >= 3 && value.every((n) => typeof n === 'number'))
    return [value[0], value[1], value[2]];
  return fail(section);
};

/** 取出一条记录里认识的字段，其余原样留下 */
const take = (body: unknown, known: readonly string[], section: string) => {
  const fields: Record<string, unknown> = {};
  const extra: Pair[] = [];
  for (const [key, value] of pairs(body, section)) {
    const name = textOrNull(key, section);
    if (name !== null && known.includes(name)) fields[name] = value;
    else extra.push([name, value]);
  }
  return { fields, extra };
};

const parseLabel = (key: unknown, body: unknown): ShipLabel => {
  const at = 'shipLabels';
  const raw = pairs(body, at).map(([k, v]): Pair => [textOrNull(k, at), v]);
  const f = Object.fromEntries(raw) as Record<string, unknown>;
  return {
    type: textOrNull(key, at),
    pre: textOrNull(f.pre, at),
    post: textOrNull(f.post, at),
    // 换行段没有开关（写成 null），一直生效
    shown: f.state === null || f.state === undefined ? true : Boolean(f.state),
    bold: Boolean(f.bold),
    italic: Boolean(f.italic),
    underline: Boolean(f.underline),
    fontSize: typeof f.fontsize === 'number' ? f.fontsize : null,
    color: rgb(f.color, at),
    raw,
  };
};

export function parseProfile(source: string): OverviewProfile {
  let root: unknown;
  try {
    // 客户端用的是 YAML 1.1，yes / no / 1:30 这类写法和 1.2 不同；silent 会连语法错误一起吞掉，不能用
    root = parse(source.replace(/^\uFEFF/, ''), { version: '1.1', logLevel: 'error' });
  } catch (error) {
    throw new OverviewError('syntax', (error as Error).message.split('\n')[0]);
  }
  if (typeof root !== 'object' || root === null || Array.isArray(root))
    throw new OverviewError('notOverview');
  const data = root as Record<string, unknown>;
  if (!SECTIONS.some((key) => key in data)) throw new OverviewError('notOverview');

  const blinks: Record<string, boolean> = {};
  for (const [key, value] of pairs(data.stateBlinks, 'stateBlinks'))
    blinks[text(key, 'stateBlinks')] = Boolean(value);
  const colors: Record<string, string> = {};
  for (const [key, value] of pairs(data.stateColorsNameList, 'stateColorsNameList'))
    colors[text(key, 'stateColorsNameList')] = text(value, 'stateColorsNameList');

  return {
    flagOrder: ints(data.flagOrder, 'flagOrder'),
    flagStates: ints(data.flagStates, 'flagStates'),
    backgroundOrder: ints(data.backgroundOrder, 'backgroundOrder'),
    backgroundStates: ints(data.backgroundStates, 'backgroundStates'),
    blinks,
    colors,
    columnOrder: strings(data.columnOrder, 'columnOrder'),
    columns: strings(data.overviewColumns, 'overviewColumns'),
    presets: pairs(data.presets, 'presets').map(([name, body]) => {
      const at = 'presets';
      const { fields, extra } = take(body, ['groups', 'filteredStates', 'alwaysShownStates'], at);
      return {
        name: text(name, at),
        groups: ints(fields.groups, at),
        filteredStates: ints(fields.filteredStates, at),
        alwaysShownStates: ints(fields.alwaysShownStates, at),
        extra,
      };
    }),
    tabs: pairs(data.tabSetup, 'tabSetup')
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([, body]) => {
        const at = 'tabSetup';
        const { fields, extra } = take(
          body,
          ['name', 'color', 'overview', 'bracket', 'tabColumns', 'tabColumnOrder'],
          at,
        );
        const tab: OverviewTab = {
          name: textOrNull(fields.name, at) ?? '',
          overview: textOrNull(fields.overview, at),
          bracket: textOrNull(fields.bracket, at),
          extra,
        };
        if ('color' in fields) tab.color = rgb(fields.color, at);
        if (fields.tabColumns) tab.columns = strings(fields.tabColumns, at);
        if (fields.tabColumnOrder) tab.columnOrder = strings(fields.tabColumnOrder, at);
        return tab;
      }),
    shipLabelOrder: list(data.shipLabelOrder, 'shipLabelOrder').map((item) =>
      textOrNull(item, 'shipLabelOrder'),
    ),
    shipLabels: pairs(data.shipLabels, 'shipLabels').map(([key, body]) => parseLabel(key, body)),
    userSettings: pairs(data.userSettings, 'userSettings').map(([key, value]) => [
      textOrNull(key, 'userSettings'),
      value,
    ]),
    extra: Object.fromEntries(
      Object.entries(data).filter(([key]) => !SECTIONS.includes(key as Section)),
    ),
    absent: SECTIONS.filter((key) => !(key in data)),
  };
}

const byKey = (a: Pair, b: Pair) => ((a[0] ?? '') < (b[0] ?? '') ? -1 : 1);

/** 客户端按字母顺序写字段 */
const sorted = (entries: Pair[]): Pair[] => [...entries].sort(byKey);

const labelBody = (label: ShipLabel): Pair[] => {
  const before = parseLabel(label.type, label.raw);
  const body = new Map(label.raw);
  const set = (key: string, field: keyof ShipLabel, value: unknown) => {
    // 新建的段没有原始字段，全部写出
    if (label.raw.length === 0 || JSON.stringify(before[field]) !== JSON.stringify(label[field]))
      body.set(key, value);
  };
  if (!body.has('type')) body.set('type', label.type);
  set('pre', 'pre', label.pre);
  set('post', 'post', label.post);
  set('state', 'shown', label.type === LINE_BREAK ? null : label.shown ? 1 : 0);
  set('bold', 'bold', label.bold);
  set('italic', 'italic', label.italic);
  set('underline', 'underline', label.underline);
  set('fontsize', 'fontSize', label.fontSize);
  set('color', 'color', label.color);
  return sorted([...body]);
};

/** 导出文件的数据结构（和客户端导出的一样）；测试用它比较往返结果 */
export function toRaw(profile: OverviewProfile): Record<string, unknown> {
  const sections: Record<Section, unknown[]> = {
    backgroundOrder: profile.backgroundOrder,
    backgroundStates: profile.backgroundStates,
    columnOrder: profile.columnOrder,
    flagOrder: profile.flagOrder,
    flagStates: profile.flagStates,
    overviewColumns: profile.columns,
    presets: profile.presets.map((preset) => [
      preset.name,
      sorted([
        ['alwaysShownStates', preset.alwaysShownStates],
        ['filteredStates', preset.filteredStates],
        ['groups', preset.groups],
        ...preset.extra,
      ]),
    ]),
    shipLabelOrder: profile.shipLabelOrder,
    shipLabels: profile.shipLabels.map((label) => [label.type, labelBody(label)]),
    stateBlinks: sorted(Object.entries(profile.blinks)),
    stateColorsNameList: sorted(Object.entries(profile.colors)),
    tabSetup: profile.tabs.map((tab, index) => {
      const body: Pair[] = [
        ['bracket', tab.bracket],
        ['name', tab.name],
        ['overview', tab.overview],
        ...tab.extra,
      ];
      if (tab.color !== undefined) body.push(['color', tab.color]);
      if (tab.columnOrder) body.push(['tabColumnOrder', tab.columnOrder]);
      if (tab.columns) body.push(['tabColumns', tab.columns]);
      return [index, sorted(body)];
    }),
    userSettings: profile.userSettings,
  };
  const out: Record<string, unknown> = { ...profile.extra };
  for (const key of SECTIONS)
    if (sections[key].length > 0 || !profile.absent.includes(key)) out[key] = sections[key];
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function serializeProfile(profile: OverviewProfile): string {
  const doc = new Document(toRaw(profile), {
    version: '1.1',
    // 标签页的列常常相同，不要写成锚点引用
    aliasDuplicateObjects: false,
  });
  // 颜色是小数：1 写成 1.0，和客户端导出的一致
  const markFloats = (node: unknown) => {
    if (!isSeq(node)) return;
    const [key, value] = (node as YAMLSeq).items;
    if (key instanceof Scalar && key.value === 'color' && isSeq(value)) {
      for (const item of (value as YAMLSeq).items)
        if (item instanceof Scalar && Number.isInteger(item.value)) item.minFractionDigits = 1;
      return;
    }
    (node as YAMLSeq).items.forEach(markFloats);
  };
  markFloats(doc.get('tabSetup'));
  markFloats(doc.get('shipLabels'));
  // directives 关掉，避免开头多出 %YAML 1.1
  return doc.toString({ lineWidth: 0, indentSeq: false, blockQuote: false, directives: false });
}
