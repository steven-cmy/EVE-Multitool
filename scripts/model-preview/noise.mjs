/** 一维的柔和噪声：算法照 CCP 公开的 carbonengine/trinity（MIT）的 TriPerlinNoise，随机表是自己的 */
const SIZE = 256;
const slopes = Array.from({ length: SIZE }, (_, i) => {
  const wave = Math.sin((i + 1) * 127.1) * 43758.5453;
  return 2 * (wave - Math.floor(wave)) - 1;
});

function noiseAt(x) {
  const cell = Math.floor(x);
  const into = x - cell;
  const at = (n) => slopes[((n % SIZE) + SIZE) % SIZE];
  const from = into * at(cell);
  const to = (into - 1) * at(cell + 1);
  return from + into * into * (3 - 2 * into) * (to - from);
}

/** 叠几层噪声，换算到 0 到 1 附近；每层振幅除以 `alpha`，频率乘 `beta` */
export function fractalAt(x, alpha, beta, layers) {
  let [sum, scale, at] = [0, 1, x];
  for (let i = 0; i < Math.min(8, Math.round(layers)); i++) {
    sum += noiseAt(at) * scale;
    scale /= alpha;
    at *= beta;
  }
  return (sum + 1) / 2;
}
