/** 把一张花纹贴到受光的球上，直接算出像素。球看成平行投影，离得很近时略有出入 */
import type { Vec3 } from './orbit';
import type { Surface } from './bodySurface';

export interface SphereView {
  /** 画布像素 */
  width: number;
  height: number;
  /** 球心在画布上的位置和半径，单位是画布像素，可以在画布外 */
  x: number;
  y: number;
  radius: number;
  /** 画面的右、上和朝向观察者的方向（星系坐标） */
  right: Vec3;
  up: Vec3;
  toward: Vec3;
  /** 恒星的方向（星系坐标，单位长度）；自己发光的球没有 */
  light?: Vec3;
  /** 整体染成这个颜色，0 到 1 */
  tint?: Vec3;
  /** 大气的颜色，0 到 255；边缘外多画 AIR 倍半径的一圈，只有朝着恒星的一侧亮 */
  air?: Vec3;
}

/** 背着恒星的一面留一点亮，看得出轮廓 */
const AMBIENT = 0.07;
/** 大气有多厚，相对半径 */
export const AIR = 0.05;

export function rasterSphere(out: Uint8ClampedArray, surface: Surface, view: SphereView): void {
  const { width, height, x: cx, y: cy, radius, right, up, toward, light, tint, air } = view;
  const { data, width: tw, height: th } = surface;
  const [tr, tg, tb] = tint ?? [1, 1, 1];
  for (let j = 0; j < height; j++) {
    const v = (cy - j - 0.5) / radius;
    for (let i = 0; i < width; i++) {
      const u = (i + 0.5 - cx) / radius;
      const at = (j * width + i) * 4;
      const flat = u * u + v * v;
      // 边缘半个像素内渐隐
      const beyond = Math.sqrt(flat) - 1;
      const cover = 0.5 - beyond * radius;
      let haze = 0;
      if (air && light && beyond < AIR && beyond > -0.12) {
        const facing =
          u * (right[0] * light[0] + right[1] * light[1] + right[2] * light[2]) +
          v * (up[0] * light[0] + up[1] * light[1] + up[2] * light[2]);
        const near = beyond > 0 ? 1 - beyond / AIR : 1 + beyond / 0.12;
        haze = near * near * Math.max(0, Math.min(1, facing + 0.25)) * 0.8;
      }
      if (cover <= 0) {
        if (haze) for (let k = 0; k < 3; k++) out[at + k] = air![k]!;
        out[at + 3] = haze * 255;
        continue;
      }
      const w = flat < 1 ? Math.sqrt(1 - flat) : 0;
      const nx = right[0] * u + up[0] * v + toward[0] * w;
      const ny = right[1] * u + up[1] * v + toward[1] * w;
      const nz = right[2] * u + up[2] * v + toward[2] * w;
      // 四个像素取平均
      const s = (Math.atan2(nx, nz) / (Math.PI * 2) + 0.5) * tw - 0.5;
      const t = (0.5 - Math.asin(ny > 1 ? 1 : ny < -1 ? -1 : ny) / Math.PI) * th - 0.5;
      const [s0, t0] = [Math.floor(s), Math.floor(t)];
      const [fs, ft] = [s - s0, t - t0];
      const left = s0 & (tw - 1);
      const next = (s0 + 1) & (tw - 1);
      const top = (t0 < 0 ? 0 : t0) * tw;
      const bottom = (t0 + 1 >= th ? th - 1 : t0 + 1) * tw;
      const a = (top + left) * 4;
      const b = (top + next) * 4;
      const c = (bottom + left) * 4;
      const d = (bottom + next) * 4;
      const wa = (1 - fs) * (1 - ft);
      const wb = fs * (1 - ft);
      const wc = (1 - fs) * ft;
      const wd = fs * ft;
      let bright: number;
      if (light) {
        const facing = nx * light[0] + ny * light[1] + nz * light[2];
        const lit = facing < -0.08 ? 0 : (facing + 0.08) / 1.08;
        const glow =
          (data[a + 3]! * wa + data[b + 3]! * wb + data[c + 3]! * wc + data[d + 3]! * wd) / 255;
        bright = AMBIENT + lit * 1.05;
        if (glow > bright) bright = glow;
      } else {
        // 恒星：边缘比中间暗
        bright = 0.85 + 0.75 * w;
      }
      out[at] = (data[a]! * wa + data[b]! * wb + data[c]! * wc + data[d]! * wd) * bright * tr;
      out[at + 1] =
        (data[a + 1]! * wa + data[b + 1]! * wb + data[c + 1]! * wc + data[d + 1]! * wd) *
        bright *
        tg;
      out[at + 2] =
        (data[a + 2]! * wa + data[b + 2]! * wb + data[c + 2]! * wc + data[d + 2]! * wd) *
        bright *
        tb;
      if (haze) {
        for (let k = 0; k < 3; k++) out[at + k] = out[at + k]! * (1 - haze) + air![k]! * haze;
      }
      out[at + 3] = cover >= 1 ? 255 : Math.max(cover, haze) * 255;
    }
  }
}
