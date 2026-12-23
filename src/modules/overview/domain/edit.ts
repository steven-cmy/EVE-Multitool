import {
  BRACKET_SHOW_ALL,
  LINE_BREAK,
  type AppearanceKind,
  type OverviewPreset,
  type OverviewProfile,
  type OverviewTab,
  type ShipLabel,
} from './profile';
import { lineBreak } from './starter';
import { APPEARANCE_STATES, REMOVED_STATES } from './states';

/** 对配置的修改。都直接改传入的对象；撤销用的副本由界面那一层负责。 */

const numeric = (a: number, b: number) => a - b;

export function setMembers(list: number[], ids: Iterable<number>, on: boolean): number[] {
  const next = new Set(list);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return [...next].sort(numeric);
}

export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** 预设名在文件里是唯一的键：重名时加序号 */
export function uniqueName(profile: OverviewProfile, wanted: string): string {
  const taken = new Set(profile.presets.map((preset) => preset.name));
  taken.add(BRACKET_SHOW_ALL);
  if (!taken.has(wanted)) return wanted;
  let n = 2;
  while (taken.has(`${wanted} ${n}`)) n++;
  return `${wanted} ${n}`;
}

export function addPreset(
  profile: OverviewProfile,
  name: string,
  from?: OverviewPreset,
): OverviewPreset {
  const preset: OverviewPreset = {
    name: uniqueName(profile, name),
    groups: [...(from?.groups ?? [])],
    filteredStates: [...(from?.filteredStates ?? [])],
    alwaysShownStates: [...(from?.alwaysShownStates ?? [])],
    extra: structuredClone(from?.extra ?? []),
  };
  profile.presets.push(preset);
  return preset;
}

/** 改名并同步引用它的标签页；空名或重名返回 false，不改 */
export function renamePreset(profile: OverviewProfile, from: string, to: string): boolean {
  const preset = profile.presets.find((item) => item.name === from);
  if (!preset || !to.trim() || to === BRACKET_SHOW_ALL) return false;
  if (from === to) return true;
  if (profile.presets.some((item) => item.name === to)) return false;
  preset.name = to;
  for (const tab of profile.tabs) {
    if (tab.overview === from) tab.overview = to;
    if (tab.bracket === from) setBracket(tab, to);
  }
  return true;
}

/** 哪些标签页在用这个预设 */
export const tabsUsing = (profile: OverviewProfile, name: string): OverviewTab[] =>
  profile.tabs.filter((tab) => tab.overview === name || tab.bracket === name);

/** 删除预设；用到它的标签页改用剩下的第一个预设，bracket 改成显示全部。最后一个不能删 */
export function removePreset(profile: OverviewProfile, name: string): boolean {
  if (profile.presets.length < 2) return false;
  const rest = profile.presets.filter((preset) => preset.name !== name);
  if (rest.length === profile.presets.length) return false;
  profile.presets = rest;
  for (const tab of profile.tabs) {
    if (tab.overview === name) tab.overview = rest[0]!.name;
    if (tab.bracket === name) setBracket(tab, BRACKET_SHOW_ALL);
  }
  return true;
}

/** 个别旧标签页带着这三个开关；改了 bracket 后它们可能与新值矛盾，去掉（多数标签页本来就没有） */
const LEGACY_BRACKET_KEYS = ['showAll', 'showNone', 'showSpecials'];

export function setBracket(tab: OverviewTab, bracket: string): void {
  const wasAll = tab.bracket === BRACKET_SHOW_ALL;
  if (wasAll !== (bracket === BRACKET_SHOW_ALL))
    tab.extra = tab.extra.filter(([key]) => !LEGACY_BRACKET_KEYS.includes(key ?? ''));
  tab.bracket = bracket;
}

/**
 * “显示所有 bracket”开关，对应标签页的 `bracket: _BracketFilterShowAll`。
 * 关掉时换回 previous（打开前用的预设）；没有就用列表的预设。
 */
export function setShowAllBrackets(
  profile: OverviewProfile,
  tab: OverviewTab,
  on: boolean,
  previous?: string | null,
): void {
  if (on) return setBracket(tab, BRACKET_SHOW_ALL);
  if (tab.bracket !== BRACKET_SHOW_ALL) return;
  const next = [previous, tab.overview, profile.presets[0]?.name].find(
    (name) => name && name !== BRACKET_SHOW_ALL,
  );
  if (next) setBracket(tab, next);
}

export type StateMode = 'show' | 'hide' | 'always';

export const stateMode = (preset: OverviewPreset, state: number): StateMode =>
  preset.alwaysShownStates.includes(state)
    ? 'always'
    : preset.filteredStates.includes(state)
      ? 'hide'
      : 'show';

export function setStateMode(preset: OverviewPreset, state: number, mode: StateMode): void {
  preset.alwaysShownStates = setMembers(preset.alwaysShownStates, [state], mode === 'always');
  preset.filteredStates = setMembers(preset.filteredStates, [state], mode === 'hide');
}

export const appearanceKey = (kind: AppearanceKind, state: number) => `${kind}_${state}`;

export const orderOf = (profile: OverviewProfile, kind: AppearanceKind) =>
  kind === 'flag' ? profile.flagOrder : profile.backgroundOrder;

export const enabledOf = (profile: OverviewProfile, kind: AppearanceKind) =>
  kind === 'flag' ? profile.flagStates : profile.backgroundStates;

export function setOrder(profile: OverviewProfile, kind: AppearanceKind, order: number[]): void {
  // 界面上看不到的已移除状态留在最后，不从文件里删掉
  const removed = orderOf(profile, kind).filter((state) => REMOVED_STATES.has(state));
  const next = [...order.filter((state) => !REMOVED_STATES.has(state)), ...removed];
  if (kind === 'flag') profile.flagOrder = next;
  else profile.backgroundOrder = next;
}

export function setEnabled(
  profile: OverviewProfile,
  kind: AppearanceKind,
  state: number,
  on: boolean,
): void {
  const next = setMembers(enabledOf(profile, kind), [state], on);
  if (kind === 'flag') profile.flagStates = next;
  else profile.backgroundStates = next;
}

/** null = 用游戏默认颜色（从文件里去掉这一条） */
export function setStateColor(
  profile: OverviewProfile,
  kind: AppearanceKind,
  state: number,
  color: string | null,
): void {
  const key = appearanceKey(kind, state);
  if (color === null) delete profile.colors[key];
  else profile.colors[key] = color;
}

/** 按 columnOrder 排好的列；文件里没列出的列接在后面 */
export const fullOrder = (order: readonly string[], all: readonly string[]): string[] => [
  ...order,
  ...all.filter((column) => !order.includes(column)),
];

/** 色标或背景的优先级；文件里没列出的状态（多是后来新增的）和客户端一样接在后面 */
export const priorityOf = (profile: OverviewProfile, kind: AppearanceKind): number[] => {
  const own = orderOf(profile, kind).filter((state) => !REMOVED_STATES.has(state));
  return [...own, ...APPEARANCE_STATES.filter((state) => !own.includes(state))];
};

/**
 * 舰船文字各段的实际顺序。顺序列表里没写到的段，客户端会接在后面（不是丢掉）；
 * 列表里有、但没有内容的段跳过，重复的只算第一次。
 */
export function labelsInOrder(profile: OverviewProfile): ShipLabel[] {
  const rest = new Map(profile.shipLabels.map((label) => [label.type, label]));
  const listed = profile.shipLabelOrder.flatMap((type) => {
    const label = rest.get(type);
    rest.delete(type);
    return label ? [label] : [];
  });
  return [...listed, ...rest.values()];
}

export function moveLabel(profile: OverviewProfile, from: number, to: number): void {
  profile.shipLabelOrder = move(
    labelsInOrder(profile).map((label) => label.type),
    from,
    to,
  );
}

/** 加上或去掉“换行”段；新加的放在最后 */
export function setLineBreak(profile: OverviewProfile, on: boolean): void {
  const order = labelsInOrder(profile).map((label) => label.type);
  profile.shipLabels = profile.shipLabels.filter((label) => label.type !== LINE_BREAK);
  profile.shipLabelOrder = order.filter((type) => type !== LINE_BREAK);
  if (!on) return;
  profile.shipLabels.push(lineBreak());
  profile.shipLabelOrder.push(LINE_BREAK);
}
