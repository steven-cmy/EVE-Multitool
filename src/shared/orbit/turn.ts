/** 游戏里的朝向（度）→ 四元数（纯函数） */
export type Turn = readonly [x: number, y: number, z: number, w: number];

interface Part {
  s: number;
  c: number;
}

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
