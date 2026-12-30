/** 特效和发光部件共用的矩阵、颜色计算。矩阵按列存，和 three.js 一样 */

// ---- 矩阵和四元数：行向量写法，和客户端一致；数组顺序正好是 three.js 的 Matrix4.fromArray ----

export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiply(a, b) {
  const out = new Array(16);
  for (let row = 0; row < 16; row += 4) {
    for (let col = 0; col < 4; col++) {
      out[row + col] =
        a[row] * b[col] +
        a[row + 1] * b[4 + col] +
        a[row + 2] * b[8 + col] +
        a[row + 3] * b[12 + col];
    }
  }
  return out;
}

export function compose(translation, rotation, scaling) {
  const [x, y, z, w] = rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = scaling ?? [1, 1, 1];
  const [tx, ty, tz] = translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

export const point = (m, [x, y, z]) =>
  [0, 1, 2].map((i) => x * m[i] + y * m[4 + i] + z * m[8 + i] + m[12 + i]);
export const direction = (m, [x, y, z]) => {
  const out = [0, 1, 2].map((i) => x * m[i] + y * m[4 + i] + z * m[8 + i]);
  const length = Math.hypot(...out) || 1;
  return out.map((v) => v / length);
};

export const mix = (a, b, t) => a.map((v, i) => v + ((b[i] ?? 0) - v) * t);
export const saturate = (color, amount) => {
  const grey = color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114;
  return amount === 1 ? color : mix([grey, grey, grey, color[3] ?? 1], color, Math.max(0, amount));
};

export const four = (value, fallback) =>
  Array.isArray(value) ? [0, 1, 2, 3].map((i) => value[i] ?? 0) : fallback;
/** 只用一个数的参数：曲线带着变的写成一个数，不变的写成四个数的第一个 */
export const single = (value, fallback) =>
  typeof value === 'number' ? value : four(value, [fallback])[0];
