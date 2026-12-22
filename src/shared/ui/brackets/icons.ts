/**
 * 站内用到的游戏 bracket 图标，文件是同目录的 {名字}.png。
 * 来自 TurtleTools 提取的游戏图标（Utility.Icons.zip 的 brackets 目录），文件名不变。
 */
export const BRACKET_ICONS = [
  'asteroidmedium',
  'battlecruiser_16',
  'battleship_16',
  'capsule_16',
  'carrier_16',
  'citadellarge',
  'citadelmedium',
  'cruiser_16',
  'destroyer_16',
  'dreadnought_16',
  'dronelightscout_16',
  'dronemediumscout_16',
  'fightersquad_16',
  'forceauxiliary_16',
  'frigate_16',
  'industrialcommand_16',
  'mobilewarpdisruptor',
  'npcfrigate_16',
  'planet',
  'rookie_16',
  'stargate',
  'station',
  'titan_16',
  'wreck',
  'wrecklootednpc',
  'wrecknpc',
] as const;
export type BracketIconName = (typeof BRACKET_ICONS)[number];

const URLS = import.meta.glob<string>('./*.png', { eager: true, query: '?url', import: 'default' });

/** 图标的地址；画布等不能用 BracketIcon 组件的地方用 */
export const bracketUrl = (name: BracketIconName): string => URLS[`./${name}.png`]!;
