/** 游戏里单独摆过朝向的空间站和星门（纯函数）。数据由 scripts/build-map-facings.mjs 从客户端取 */
import file from '../data/facings.json';

type Turn = readonly [x: number, y: number, z: number, w: number];

const facings: Readonly<Record<string, readonly number[]>> = file.facings;

/** 先绕 Z 滚转，再绕 X 俯仰，最后绕 Y 偏航，单位度 → 四元数。和游戏的顺序相同 */
export function turnOf(yaw: number, pitch: number, roll: number): Turn {
  const [y, x, z] = [yaw, pitch, roll].map((v) => {
    const half = (v * Math.PI) / 360;
    return { s: Math.sin(half), c: Math.cos(half) };
  }) as [Part, Part, Part];
  return [
    y.c * x.s * z.c + y.s * x.c * z.s,
    y.s * x.c * z.c - y.c * x.s * z.s,
    y.c * x.c * z.s - y.s * x.s * z.c,
    y.c * x.c * z.c + y.s * x.s * z.s,
  ];
}
interface Part {
  s: number;
  c: number;
}

/** 这座空间站或星门在游戏里转了多少；没有单独写的是 undefined */
export function facingOf(id: number): Turn | undefined {
  const [yaw, pitch, roll] = facings[id] ?? [];
  return yaw === undefined ? undefined : turnOf(yaw, pitch!, roll!);
}
