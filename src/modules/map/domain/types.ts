/** 星图里的一个星系；坐标单位光年 */
export interface MapSystem {
  id: number;
  /** 当前语言的名称 */
  name: string;
  regionID: number;
  constellationID: number;
  security: number;
  /** 控制它的 NPC 势力（SDE 的 factionID，沿用星座、星域的设定），没有为 0 */
  factionID: number;
  /** 三维真实坐标 */
  position: readonly [number, number, number];
  /** 二维星图布局；只有已知空间有 */
  flat?: readonly [number, number];
}

export type MapMode = '2d' | '3d';
