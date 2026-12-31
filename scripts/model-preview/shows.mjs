/** 按按钮才放的两个特效：光明之子星门的云，和 Jita 4-4 的节日烟花。游戏里各有触发条件，这里不看 */

/** 伊恩-奥斯塔通往皮尔米特的星门；同类型的别的星门没有这个特效 */
export const CLOUD_GATE = 50000302;
/** Jita 4-4 的物品类型，全游戏只有这一座 */
export const JITA = 52678;

const CLOUD = 'res:/fisfx/environment/unique/col/col_cloud_01a.black';
const FIREWORKS = 'res:/dx9/model/station/caldari/jita/effects/jita_structure_firework_';
/** 焰火摆在空间站的哪里，和它的外部特效一样 */
const PLACE = [0, -12000, 35000];

/** 控制器里管出现、消失的变量 */
export const CLOUD_ON = { DisplayMe: 1, DoTransition: 1 };
export const CLOUD_OFF = { DisplayMe: 0, DoTransition: 1 };
/** 不看过程，直接是完全出现的样子 */
export const CLOUD_STILL = { DisplayMe: 1, DoTransition: 0 };
/** 按了消失以后多少秒完全看不见，文件里 `on_2_off` 那一段的长度 */
export const CLOUD_FADE = 22;

/** 放烟花时空间站自己的灯先暗下去，再开始放 */
export const STATION_DARK = { _specialEvent: 1 };
export const STATION_BRIGHT = { _specialEvent: 0 };
export const FIREWORKS_AFTER = 2;
/** 从按下去算起，过这么多秒空间站的灯再亮起来 */
export const FIREWORKS_DARK = 22;

/** 离中心最远到哪里，米：地图上画多大一块，镜头退到多远 */
export const REACH = { cloud: 72000, fireworks: 190000 };

/** @returns 要读的文件，`lasts` 是放多少秒 */
export const cloudShow = () => [{ path: CLOUD, lasts: Infinity }];

/** 一轮烟花：五种里随机一种放 20 秒；城里的那种有一半机会同时放 30 秒，都是文件写的 */
export function fireworksShow(random = Math.random) {
  const which = 'abcde'[Math.min(4, Math.floor(random() * 5))];
  return [
    { path: `${FIREWORKS}01${which}.black`, lasts: 20, translation: PLACE },
    ...(random() < 0.5 ? [{ path: `${FIREWORKS}02a.black`, lasts: 30, translation: PLACE }] : []),
  ];
}
