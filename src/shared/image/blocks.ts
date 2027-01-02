/** 在 CPU 上解开 BC1、BC3 压缩块：显卡不收的立体贴图，和画到 canvas 上的图。只解最大的一级 */

const COLORS = new Uint8Array(16);
const ALPHAS = new Uint8Array(8);

function readColors(from: Uint8Array, at: number, fourColors: boolean): void {
  for (let i = 0; i < 2; i++) {
    const value = from[at + i * 2]! | (from[at + i * 2 + 1]! << 8);
    COLORS[i * 4] = ((value >> 11) * 255) / 31;
    COLORS[i * 4 + 1] = (((value >> 5) & 63) * 255) / 63;
    COLORS[i * 4 + 2] = ((value & 31) * 255) / 31;
    COLORS[i * 4 + 3] = 255;
  }
  const first = from[at]! | (from[at + 1]! << 8);
  const second = from[at + 2]! | (from[at + 3]! << 8);
  const thirds = fourColors || first > second;
  for (let c = 0; c < 4; c++) {
    const [a, b] = [COLORS[c]!, COLORS[4 + c]!];
    COLORS[8 + c] = thirds ? (a * 2 + b) / 3 : (a + b) / 2;
    COLORS[12 + c] = thirds ? (a + b * 2) / 3 : 0;
  }
}

function readAlphas(from: Uint8Array, at: number): void {
  const [a, b] = [from[at]!, from[at + 1]!];
  ALPHAS[0] = a;
  ALPHAS[1] = b;
  const steps = a > b ? 7 : 5;
  for (let i = 1; i < steps; i++) ALPHAS[i + 1] = ((steps - i) * a + i * b) / steps;
  if (a <= b) {
    ALPHAS[6] = 0;
    ALPHAS[7] = 255;
  }
}

/** 返回 RGBA8，各层依次排 */
export function unpackBlocks(
  from: Uint8Array,
  format: 'bc1' | 'bc3',
  width: number,
  height: number,
  depth: number,
): Uint8Array {
  const block = format === 'bc1' ? 8 : 16;
  const across = Math.ceil(width / 4);
  const down = Math.ceil(height / 4);
  if (from.length < across * down * depth * block) throw new Error('DDS file is cut short');
  const out = new Uint8Array(width * height * depth * 4);
  let at = 0;
  for (let z = 0; z < depth; z++) {
    for (let by = 0; by < down; by++) {
      for (let bx = 0; bx < across; bx++, at += block) {
        const color = at + block - 8;
        readColors(from, color, format === 'bc3');
        if (format === 'bc3') readAlphas(from, at);
        for (let i = 0; i < 16; i++) {
          const x = bx * 4 + (i & 3);
          const y = by * 4 + (i >> 2);
          if (x >= width || y >= height) continue;
          const pick = ((from[color + 4 + (i >> 2)]! >> ((i & 3) * 2)) & 3) * 4;
          const to = ((z * height + y) * width + x) * 4;
          out[to] = COLORS[pick]!;
          out[to + 1] = COLORS[pick + 1]!;
          out[to + 2] = COLORS[pick + 2]!;
          out[to + 3] = format === 'bc3' ? ALPHAS[alphaIndex(from, at + 2, i)]! : COLORS[pick + 3]!;
        }
      }
    }
  }
  return out;
}

/** 每个像素 3 位，跨字节 */
function alphaIndex(from: Uint8Array, at: number, pixel: number): number {
  const bit = pixel * 3;
  const byte = at + (bit >> 3);
  const pair = from[byte]! | ((bit >> 3 < 5 ? from[byte + 1]! : 0) << 8);
  return (pair >> (bit & 7)) & 7;
}
