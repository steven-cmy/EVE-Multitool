/**
 * 恒星的颜色。表面的（sRGB）量自客户端自带的恒星小图（ui/texture/classes/agency/sunbackgrounds），
 * 蓝色那颗和 Jita 太阳的录像对过，差不超过 5。颜色条本身的明暗不能直接用：游戏会自动调曝光。
 */
import { type Color, Matrix3, Vector3 } from 'three';

export interface Tone {
  /** 表面的暗斑、平时、亮纹 */
  surface: readonly [number, number, number];
  /** 靠近时周围的雾是什么颜色（线性），客户端 env_sun_*.black 里写的 */
  haze: readonly [number, number, number];
}

const TONES: Record<string, Tone> = {
  blue_01a: { surface: [0x415e92, 0x5075af, 0x6c99d3], haze: [0.54, 1.02, 2] },
  blue_01b: { surface: [0x437096, 0x528ab5, 0x6cb2e5], haze: [0.65, 1.31, 2] },
  blue_01c: { surface: [0x2d4475, 0x5d94cd, 0xb8e5fa], haze: [0.49, 1.06, 2] },
  blue_small_01a: { surface: [0x638dc9, 0x84b3e8, 0xccedff], haze: [0.43, 1.23, 2] },
  blue_sun_01a: { surface: [0x3d5d95, 0x5981bc, 0x7aa7dc], haze: [0.43, 0.93, 2] },
  orange_01a: { surface: [0xf76718, 0xff801b, 0xffa923], haze: [2, 0.51, 0.05] },
  orange_01b: { surface: [0xe53115, 0xfc4c16, 0xff761c], haze: [2, 0.36, 0.02] },
  orange_01c: { surface: [0xcc572e, 0xe66c37, 0xf78840], haze: [2, 0.38, 0.09] },
  orange_radiating_01a: { surface: [0xff8a18, 0xffaa1d, 0xffdc4b], haze: [2, 0.49, 0.09] },
  orange_radiating_01b: { surface: [0x5f0800, 0x9f1503, 0xf34a14], haze: [2, 0.27, 0.04] },
  orange_radiating_01c: { surface: [0xf48248, 0xff9753, 0xffbc68], haze: [2, 0.6, 0.16] },
  orange_sun_01a: { surface: [0xe43412, 0xff5718, 0xff8824], haze: [2, 0.38, 0.05] },
  orange_sun_01b: { surface: [0xfd5318, 0xff7719, 0xff9b23], haze: [2, 0.42, 0.09] },
  pink_hazy_01a: { surface: [0x7e6a96, 0x957fab, 0xb69ec6], haze: [1.3, 0.85, 1.5] },
  pink_hazy_01b: { surface: [0x7b578a, 0x91699e, 0xad84b7], haze: [1.3, 0.43, 1.3] },
  pink_sun_small_01a: { surface: [0xad83bb, 0xd5aedd, 0xfce8fd], haze: [1.51, 0.86, 2] },
  pink_sun_small_01b: { surface: [0xad83bb, 0xd5aedd, 0xfce8fd], haze: [1, 0.5, 1.3] },
  purple_sun_01a: { surface: [0xb7b6e6, 0xd6d6fa, 0xeeeeff], haze: [0.86, 0.75, 2] },
  red_01a: { surface: [0xf71400, 0xff3100, 0xff4c02], haze: [2, 0.11, 0.01] },
  red_01b: { surface: [0xf00e01, 0xfd2002, 0xff5804], haze: [2, 0.08, 0.01] },
  white_01a: { surface: [0xd1dce9, 0xe0e9f3, 0xf2f9fe], haze: [0.75, 1.17, 2] },
  white_01b: { surface: [0xe0e7de, 0xeef3ec, 0xfbfef9], haze: [1.55, 2, 1.17] },
  white_tiny_01a: { surface: [0xcad6e5, 0xdee9f4, 0xf5fafe], haze: [1, 1.58, 2] },
  white_tiny_01b: { surface: [0xd3dbd2, 0xecf2ea, 0xfdfefc], haze: [1.58, 2, 1.14] },
  yellow_01a: { surface: [0xffcc40, 0xffde59, 0xfff388], haze: [2, 0.98, 0.22] },
  yellow_01b: { surface: [0xf99521, 0xffc035, 0xffe366], haze: [2, 0.67, 0.09] },
  yellow_01c: { surface: [0x6f1001, 0x942602, 0xe2691f], haze: [2, 0.45, 0.02] },
  yellow_small_01a: { surface: [0xfb9e24, 0xffd347, 0xfff690], haze: [2, 0.64, 0.09] },
  yellow_small_01b: { surface: [0xffbb2d, 0xffd749, 0xfff89a], haze: [2, 0.67, 0.07] },
};

/** 按外形文件找；特殊的恒星没有小图 */
export const toneOf = (file: string | undefined): Tone | undefined =>
  TONES[/\/sun_(\w+)\.(?:red|black)$/i.exec(file ?? '')?.[1]?.toLowerCase() ?? ''];

const BEFORE = new Matrix3()
  .set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777)
  .invert();
const AFTER = new Matrix3()
  .set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602)
  .invert();
/** 再亮就成了无穷大 */
const MOST = 0.88;

/** 画面上要这个颜色，色调映射之前该是多少：three.js 的 ACESFilmicToneMapping 倒过来算 */
export function beforeToneMapping({ r, g, b }: Pick<Color, 'r' | 'g' | 'b'>): Vector3 {
  const color = new Vector3(r, g, b).applyMatrix3(AFTER);
  const undo = (value: number) => {
    const y = Math.min(MOST, Math.max(0, value));
    const [a, half, c] = [
      1 - 0.983729 * y,
      (0.0245786 - 0.432951 * y) / 2,
      -0.000090537 - 0.238081 * y,
    ];
    return (Math.sqrt(half * half - a * c) - half) / a;
  };
  color.set(undo(color.x), undo(color.y), undo(color.z));
  return color.applyMatrix3(BEFORE).multiplyScalar(0.6).max(new Vector3());
}
