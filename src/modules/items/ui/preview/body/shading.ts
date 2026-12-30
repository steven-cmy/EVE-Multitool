/** 天体各层着色器共用的部分。颜色都是线性的高动态范围，由 BodyScene 最后统一换算 */
import {
  AddEquation,
  CustomBlending,
  DataTexture,
  DoubleSide,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  type Side,
  SrcAlphaFactor,
  type Texture,
  Vector4,
} from 'three';
import type { DdsImage } from '../dds';
import type { BodyLayer } from './bodyApi';
import type { Tone } from './tones';

/** 贴图各通道的平均值和起伏，0 到 1 */
export interface Levels {
  mean: number[];
  spread: number[];
}

/** 只看没压缩的（颜色条、立体贴图）；抽样算就够了 */
export function levelsOf(image: DdsImage | undefined): Levels {
  const data = image?.format === 'rgba8' ? image.mipmaps[0]!.data : undefined;
  const mean = [0.5, 0.5, 0.5, 0.5];
  const spread = [0.2, 0.2, 0.2, 0.2];
  if (!data) return { mean, spread };
  const step = Math.max(1, Math.floor(data.length / 4 / 20_000) | 1);
  for (let c = 0; c < 4; c++) {
    let [count, sum, squares] = [0, 0, 0];
    for (let i = c; i < data.length; i += step * 4) {
      const value = data[i]! / 255;
      count++;
      sum += value;
      squares += value * value;
    }
    mean[c] = sum / count;
    spread[c] = Math.max(0.01, Math.sqrt(Math.max(0, squares / count - mean[c]! ** 2)));
  }
  return { mean, spread };
}

/** 横着的颜色条在 `at`（0 到 1）处的颜色 */
export function sampleRamp(image: DdsImage | undefined, at: number): number[] {
  const first = image?.format === 'rgba8' ? image.mipmaps[0] : undefined;
  if (!first) return [0.6, 0.6, 0.6];
  const from = Math.min(first.width - 1, Math.floor(at * first.width)) * 4;
  return [0, 1, 2].map((i) => first.data[from + i]! / 255);
}

/** 让颜色条里最亮的通道平均到 1 要乘多少；按亮度算的话红色的会被提到发白。颜色按平方换算成线性 */
export const rampGain = ({ mean }: Levels): number =>
  Math.min(8, 1 / Math.max(0.02, ...mean.slice(0, 3).map((value) => value ** 2)));

export interface LayerContext {
  time: { value: number };
  /** 恒星远得只剩一团光：0 看得清圆盘，1 盘面被光盖住 */
  glare: { value: number };
  levels: (path: string | undefined) => Levels;
  /** 颜色条在这个位置的颜色，0 到 1，和文件里一样 */
  sample: (path: string | undefined, at: number) => number[];
  /** 量过的恒星表面颜色，见 tones.ts */
  tone?: Tone;
  /** 贴图读不到时给一张纯色的 */
  texture: (path: string | undefined, fallback?: 'white' | 'black') => Texture;
}

const plain = (level: number, alpha: number) => {
  const texture = new DataTexture(new Uint8Array([level, level, level, alpha]), 1, 1);
  texture.needsUpdate = true;
  return texture;
};
export const WHITE = plain(255, 255);
export const BLACK = plain(0, 0);

export const four = (values: number[] | undefined, fallback: number[] = [0, 0, 0, 0]): Vector4 => {
  const from = values ?? fallback;
  return new Vector4(from[0] ?? 0, from[1] ?? 0, from[2] ?? 0, from[3] ?? 0);
};

/** `facing` 的矩阵每帧由 BodyScene 写进 modelMatrix，这里不用管 */
export const VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vDir, vWorld, vNormalDir;
void main() {
  vUv = uv;
  vDir = position;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalDir = transpose(inverse(mat3(modelMatrix))) * normal;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

export const VARYINGS = /* glsl */ `
precision highp sampler3D;
uniform float uTime;
varying vec2 vUv;
varying vec3 vDir, vWorld, vNormalDir;
`;

const BLENDING = {
  solid: {},
  add: {
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  },
  over: {
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: SrcAlphaFactor,
    blendDst: OneMinusSrcAlphaFactor,
  },
} as const;

export function layerMaterial(
  { blend }: Pick<BodyLayer, 'blend'>,
  { time, glare }: LayerContext,
  uniforms: Record<string, unknown>,
  fragment: string,
  { side = DoubleSide, vertex = VERTEX }: { side?: Side; vertex?: string } = {},
): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uTime: time,
      uGlare: glare,
      ...Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])),
    },
    side,
    vertexShader: vertex,
    fragmentShader: VARYINGS + fragment,
    ...BLENDING[blend],
  });
}
