export interface Ball {
  /** 花纹怎么上色：按高低、岩浆（暗处发光）、气态行星的条带、恒星 */
  kind: 'height' | 'lava' | 'bands' | 'star';
  map: string;
  /** 恒星的颜色条 */
  ramp?: string;
  /** 从花纹的暗处到亮处；条带的是红、绿、蓝三个通道各代表的颜色 */
  tints: [number, number, number][];
}
export function ballFile(file?: string): string | undefined;
export function ballOf(tree: unknown, pattern?: string): Ball | undefined;
export function shrinkDds(body: Uint8Array, max: number): Uint8Array;
