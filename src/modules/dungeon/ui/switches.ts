import { savedSwitch } from '@/shared/ui/savedSwitch';

/** 副本地图里画不画看不见的东西 */
export const unseenShown = savedSwitch('dungeon.unseen');
/** 布景显不显示图标、能不能选中；模型不受影响 */
export const sceneryShown = savedSwitch('dungeon.scenery');
/** 画不画模型 */
export const modelsShown = savedSwitch('dungeon.models');
