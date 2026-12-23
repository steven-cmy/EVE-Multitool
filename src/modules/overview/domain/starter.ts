import type { SdeGroup } from '@/core/sde';
import { CATEGORY_SHIP, isOverviewGroup } from './groups';
import {
  BRACKET_SHOW_ALL,
  COLUMNS,
  LINE_BREAK,
  type OverviewProfile,
  type ShipLabel,
} from './profile';
import { APPEARANCE_STATES } from './states';

/** 起步配置里每个预设的名字，由界面按当前语言给出 */
export interface StarterNames {
  all: string;
  ships: string;
  pve: string;
  travel: string;
  mining: string;
}

const CATEGORY_ENTITY = 11;
const CATEGORY_ASTEROID = 25;
const CATEGORY_STRUCTURE = 65;
const STARGATE = 10;
const STATION = 15;
const WARP_IN = [6, 7, 8, 9, STARGATE, STATION, 366];
const WRECKS_AND_CANS = [12, 186, 306];

const label = (type: string | null, part: Partial<ShipLabel> = {}): ShipLabel => ({
  type,
  pre: '',
  post: '',
  shown: true,
  bold: false,
  italic: false,
  underline: false,
  fontSize: 12,
  color: null,
  raw: [],
  ...part,
});

export const lineBreak = (): ShipLabel =>
  label(LINE_BREAK, { pre: null, post: null, fontSize: null });

/** 没有导出文件时的起点：几个通用预设，状态顺序和列顺序用客户端默认 */
export function buildStarter(all: readonly SdeGroup[], names: StarterNames): OverviewProfile {
  const groups = all.filter(isOverviewGroup);
  const pick = (test: (group: SdeGroup) => boolean) =>
    groups
      .filter(test)
      .map((group) => group.groupID)
      .sort((a, b) => a - b);
  const inCategory =
    (...ids: number[]) =>
    (group: SdeGroup) =>
      ids.includes(group.categoryID);
  const presets: [string, number[]][] = [
    [names.all, pick(() => true)],
    [
      names.ships,
      pick(
        (g) => g.categoryID === CATEGORY_SHIP || g.groupID === STARGATE || g.groupID === STATION,
      ),
    ],
    [
      names.pve,
      pick(
        (g) =>
          inCategory(CATEGORY_ENTITY)(g) ||
          [...WRECKS_AND_CANS, STARGATE, STATION, 366].includes(g.groupID),
      ),
    ],
    [names.travel, pick((g) => inCategory(CATEGORY_STRUCTURE)(g) || WARP_IN.includes(g.groupID))],
    [names.mining, pick((g) => inCategory(CATEGORY_ASTEROID)(g) || [STATION].includes(g.groupID))],
  ];
  return {
    flagOrder: [...APPEARANCE_STATES],
    flagStates: APPEARANCE_STATES.filter((id) => id !== 66 && id !== 48).sort((a, b) => a - b),
    backgroundOrder: [...APPEARANCE_STATES],
    backgroundStates: [9, 11, 12, 13, 14, 15, 16, 18, 19, 44, 45, 49, 50, 51, 52],
    blinks: {
      background_13: false,
      background_44: false,
      flag_13: true,
      flag_51: true,
      flag_52: true,
      flag_9: true,
    },
    colors: {
      background_12: 'darkBlue',
      background_16: 'darkBlue',
      background_18: 'red',
      background_44: 'red',
      background_45: 'blue',
      background_49: 'blue',
      background_50: 'orange',
      background_51: 'orange',
      background_52: 'orange',
      background_9: 'orange',
    },
    columnOrder: [...COLUMNS],
    columns: ['ALLIANCE', 'CORPORATION', 'DISTANCE', 'ICON', 'NAME', 'TAG', 'TYPE', 'VELOCITY'],
    presets: presets.map(([name, ids]) => ({
      name,
      groups: ids,
      filteredStates: [],
      alwaysShownStates: [],
      extra: [],
    })),
    tabs: presets.map(([name]) => ({
      name,
      color: null,
      overview: name,
      bracket: BRACKET_SHOW_ALL,
      extra: [],
    })),
    shipLabelOrder: [
      'ship type',
      'alliance',
      'corporation',
      LINE_BREAK,
      'pilot name',
      'ship name',
      null,
    ],
    shipLabels: [
      label(null, { fontSize: null }),
      label('alliance', { pre: ' [', post: ']' }),
      label('corporation', { pre: ' [', post: ']' }),
      lineBreak(),
      label('pilot name'),
      label('ship name', { shown: false, pre: ' ' }),
      label('ship type', { bold: true }),
    ],
    userSettings: [],
    extra: {},
    absent: [],
  };
}
