/**
 * 恒星的镜头光晕。每一片的贴图、颜色、大小和曲线来自客户端（见 scripts/model-preview/flares.mjs）。
 * 着色器没有公开：贴图乘颜色再乘强度、按屏幕坐标放置，是按参数推的；颜色的深浅按画面调过。
 * 遮挡和远近的规则照 CCP 开源的 trinity（EveLensflare.cpp、EveOccluder.cpp，MIT）。
 */
import {
  CustomBlending,
  DoubleSide,
  Mesh,
  OneFactor,
  type PerspectiveCamera,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import type { Flare, FlareCurve } from '../../../../../../scripts/model-preview/flares.mjs';
import { readMesh } from '../effects';
import { four } from './shading';

type Keys = FlareCurve['keys'];

export function curveAt(keys: Keys, time: number): number {
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (!first || !last) return 0;
  if (time <= first[0]) return first[1];
  if (time >= last[0]) return last[1];
  const next = keys.findIndex(([at]) => at > time);
  const [from, to] = [keys[next - 1]!, keys[next]!];
  const length = to[0] - from[0];
  const t = (time - from[0]) / length;
  if (from[4] === 0) return from[1];
  if (from[4] === 1) return from[1] + (to[1] - from[1]) * t;
  const [t2, t3] = [t * t, t * t * t];
  return (
    from[1] * (2 * t3 - 3 * t2 + 1) +
    from[3] * length * (t3 - 2 * t2 + t) +
    to[1] * (3 * t2 - 2 * t3) +
    to[2] * length * (t3 - t2)
  );
}

/** 曲线的自变量；`x`、`y` 是恒星在屏幕上的位置，-1 到 1 */
export const curveInputs = (x: number, y: number): Record<FlareCurve['by'], number> => ({
  edge: Math.max(Math.abs(x), Math.abs(y)),
  center: Math.hypot(x, y),
  angle: Math.atan2(y, x) + Math.PI,
  x: x + 10,
  y: y + 10,
});

/** 遮挡用的两个环有多大（弧度的正切）；客户端里是宽 50 和 15 的面片，放在 900 远处 */
const RINGS = [25 / 900, 7.5 / 900];
const SPOTS = 24;

/** 恒星没被挡住的比例：大小两个环各算一遍再相乘。`hidden` 判断一个方向有没有被挡住 */
export function visibleShare(direction: Vector3, hidden: (ray: Vector3) => boolean): number {
  const side = new Vector3(direction.y, direction.z, direction.x).cross(direction).normalize();
  const up = new Vector3().crossVectors(direction, side).normalize();
  return RINGS.reduce((share, size) => {
    let open = 0;
    for (let i = 0; i < SPOTS; i++) {
      const angle = (i / SPOTS) * Math.PI * 2;
      const ray = direction
        .clone()
        .addScaledVector(side, Math.cos(angle) * size)
        .addScaledVector(up, Math.sin(angle) * size)
        .normalize();
      if (!hidden(ray)) open++;
    }
    return (share * open) / SPOTS;
  }, 1);
}

/** 离得越远越小；距离的单位是 AU */
export const flareSize = (au: number): number => 1.5 / Math.log(au + 2.71);

interface Sprite {
  material: ShaderMaterial;
  base: Record<string, number[]>;
  uniforms: Record<string, Vector4>;
}
const PARAMS = {
  Color: [1, 1, 1, 1],
  Intensity: [1, 0, 1, 0],
  Scale: [1, 0, 0, 1],
  Size: [1, 1, 0, 0],
  CenterShift: [0, 0, 0, 0],
  Shift: [0, 0, 0, 0],
  Rotation: [0, 0, 0, 0],
  RotationToCenter: [0, 0, 0, 0],
  ViewAngleStrength: [0, 0, 0, 0],
};

export class FlareSprites {
  readonly meshes: Mesh[] = [];
  private readonly sprites: Sprite[] = [];
  private readonly shared = {
    uSun: { value: new Vector2() },
    uAspect: { value: 1 },
    uSize: { value: 1 },
    uShare: { value: 1 },
  };

  constructor(
    private readonly flare: Flare,
    geometry: ArrayBuffer,
    texture: (path: string | undefined) => Texture,
  ) {
    for (const { area, params, maps } of flare.parts) {
      const base = Object.fromEntries(
        Object.entries(PARAMS).map(([name, fallback]) => [name, params[name] ?? fallback]),
      );
      const uniforms = Object.fromEntries(
        Object.entries(base).map(([name, value]) => [name, four(value)]),
      );
      const material = new ShaderMaterial({
        uniforms: {
          ...this.shared,
          tMap: { value: texture(maps.TexMap) },
          tModulation: { value: texture(maps.ModulationTexMap) },
          ...Object.fromEntries(
            Object.entries(uniforms).map(([name, value]) => [
              name === 'Size' ? 'uSizes' : `u${name}`,
              { value },
            ]),
          ),
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        side: DoubleSide,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneFactor,
      });
      const mesh = new Mesh(readMesh(geometry, area, 1), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1000;
      this.meshes.push(mesh);
      this.sprites.push({ material, base, uniforms });
    }
  }

  /**
   * @param direction 从镜头看恒星在哪边
   * @param size 整体大小
   * @param share 亮度，0 到 1
   */
  update(camera: PerspectiveCamera, direction: Vector3, size: number, share: number): void {
    camera.updateMatrixWorld();
    const ahead = direction.dot(camera.getWorldDirection(new Vector3()));
    const at = camera.position.clone().add(direction).project(camera);
    // 转到身后就没有了
    const seen = ahead > 0 && share > 0.002;
    for (const mesh of this.meshes) mesh.visible = seen;
    if (!seen) return;
    this.shared.uSun.value.set(at.x, at.y);
    this.shared.uAspect.value = camera.aspect;
    this.shared.uSize.value = size;
    this.shared.uShare.value = share;
    const inputs = curveInputs(at.x, at.y);
    for (const { by, keys, targets } of this.flare.curves) {
      const value = curveAt(keys, inputs[by]);
      for (const { part, param, at: component } of targets) {
        this.sprites[part]?.uniforms[param]?.setComponent(component, value);
      }
    }
  }
}

const VERTEX = /* glsl */ `
uniform vec2 uSun;
uniform float uAspect, uSize;
uniform vec4 uScale, uSizes, uCenterShift, uShift, uRotation, uRotationToCenter;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec2 sun = vec2(uSun.x * uAspect, uSun.y);
  float turn = uRotation.x + (uRotationToCenter.x > 0.5 ? atan(sun.y, sun.x) : 0.0);
  vec2 corner = position.xy * uSizes.xy * uScale.x * uSize * 2.0;
  corner = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * corner;
  // 顺着恒星和屏幕中心的连线排开：0 在恒星上，1 在中心，2 在对面
  vec2 place = sun * (1.0 - uCenterShift.x) + uShift.xy * vec2(uAspect, 1.0);
  gl_Position = vec4((place + corner) / vec2(uAspect, 1.0), 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D tMap, tModulation;
uniform vec2 uSun;
uniform float uShare;
uniform vec4 uColor, uIntensity, uViewAngleStrength;
varying vec2 vUv;
void main() {
  // 第二张贴图随视角转动，光芒会跟着闪
  float turn = uViewAngleStrength.x * (uSun.x + uSun.y);
  vec2 at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * (vUv - 0.5) + 0.5;
  vec3 ink = texture2D(tMap, vUv).rgb * texture2D(tModulation, at).rgb;
  gl_FragColor = vec4(ink * ink * pow(max(uColor.rgb, 0.0), vec3(1.5)) * max(0.0, uIntensity.x) * uShare, 1.0);
}`;
