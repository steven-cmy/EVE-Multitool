import type { BridgeLayer } from '../domain/bridges';
import type { GroupLevel } from '../domain/grouping';
import type { LinkScope } from '../domain/mapLabels';
import type { ModeGroupID } from '../domain/modes';

/** 游戏客户端里星图用的图标，放在 icons/，来源见 README */
export type GameIconName =
  | ModeGroupID
  | `layout-${GroupLevel}`
  | `links-${LinkScope}`
  | `bridges-${BridgeLayer}`
  | '2d'
  | '3d'
  | 'destination'
  | 'focus'
  | 'more'
  | 'north'
  | 'person'
  | 'search'
  | 'solar-system'
  | 'waypoint';

const files = import.meta.glob<string>('./icons/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const gameIconUrl = (name: GameIconName): string => files[`./icons/${name}.png`] ?? '';
