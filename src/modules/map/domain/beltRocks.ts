/** 小行星带拉近后的岩石：模型是客户端里的凡晶石小行星，SDE 没有每块石头的位置，这里沿一段弧摆开 */
import type { SimplePart } from '@/modules/items';
import type { Vec3 } from '@/shared/orbit/camera';

/** SDE graphics：凡晶石小行星（小）的四种外形 */
const ROCKS = [32509, 32510, 32511, 32512];
const COUNT = 30;

/** mulberry32：给一个整数，得到一串固定的随机数 */
function randomOf(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 坐标以半径为 1；同一条带每次都一样 */
export function beltRocks(id: number): SimplePart[] {
  const random = randomOf(id);
  const start = random() * Math.PI * 2;
  return Array.from({ length: COUNT }, (_, i) => {
    const angle = start + (random() + random() - 1) * 1.9;
    const far = 0.8 + random() * 0.18;
    const at: Vec3 = [Math.cos(angle) * far, (random() - 0.5) * 0.22, Math.sin(angle) * far];
    // 均匀分布的随机朝向
    const [a, b, c] = [random(), random() * Math.PI * 2, random() * Math.PI * 2];
    const [p, q] = [Math.sqrt(1 - a), Math.sqrt(a)];
    return {
      graphicID: ROCKS[i % ROCKS.length]!,
      at,
      scale: 0.08 + 0.2 * random() ** 2,
      rotation: [p * Math.sin(b), p * Math.cos(b), q * Math.sin(c), q * Math.cos(c)],
    };
  });
}
