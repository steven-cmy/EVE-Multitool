/**
 * 工具图标：游戏客户端自己的界面图标，原样放在 toolIcons/，文件名就是客户端里的文件名
 * （客户端 build 3857798，`res:/ui/texture/windowicons/`；三个 32 像素的来自 `eveicon/category_icons/`）。
 * 都是白色加透明度的单色图，显示时当遮罩用，颜色跟着文字走。
 */
export const toolIconNames = [
  'agentfinder',
  'calendar',
  'combatlog',
  'complete_dungeons',
  'drones',
  'fitting',
  'industry',
  'map',
  'market',
  'marketdeliveries',
  'miningledger',
  'notepad',
  'opportunitiestree',
  'overview',
  'paint_tool',
  'peopleandplaces',
  'planets',
  'question',
  'reprocess',
  'structurebrowser',
  'warreport',
  'wormholes',
] as const;

export type ToolIconName = (typeof toolIconNames)[number];

const files = import.meta.glob<string>('./toolIcons/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const toolIconUrl = (name: ToolIconName): string => files[`./toolIcons/${name}.png`] ?? '';

/** 客户端只有 32 像素版的图标留白较少，要画小一些才和其他图标一样大 */
const scales: Partial<Record<ToolIconName, number>> = {
  complete_dungeons: 0.83,
  wormholes: 0.83,
};

/** 图片画多大：占图标边长的比例 */
export const toolIconScale = (name: ToolIconName): number => scales[name] ?? 1;
