export interface FlarePart {
  name: string;
  area: number;
  params: Record<string, number[]>;
  maps: Record<string, string>;
}
export interface FlareCurve {
  /** 恒星在屏幕上：离边缘、离中心多远，角度，横、纵坐标 */
  by: 'edge' | 'center' | 'angle' | 'x' | 'y';
  /** 时间、值、左切线、右切线、插值方式（0 不变、1 直线、2 曲线） */
  keys: [number, number, number, number, number][];
  targets: { part: number; param: string; at: number }[];
}
export interface Flare {
  geometry: string;
  parts: FlarePart[];
  curves: FlareCurve[];
}
export function flareFile(sunFile?: string): string | undefined;
export function flareOf(tree: unknown): Flare;
