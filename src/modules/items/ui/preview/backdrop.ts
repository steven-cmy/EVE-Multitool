/** 不开星云时的背景：客户端信息窗口的暗色底、一团势力颜色的光和势力徽标，始终在画面同一处 */
import { Mesh, PlaneGeometry, ShaderMaterial, type Texture, Vector2, Vector3 } from 'three';
import type { ModelBackdrop, Vec3 } from './modelApi';

/** 画面上边缘的视线正切值；按游戏里信息窗口的截图量出来的 */
const HALF_HEIGHT = 0.655;
/** 徽标和光的亮度，对照同一张截图 */
const LOGO_LEVEL = 0.055;
/** 徽标的面片比单位方片大多少，也是量出来的 */
const LOGO_SCALE = 1.67;
const GLOW_LEVEL = 0.042;

export class Backdrop {
  readonly mesh: Mesh;
  private readonly aspect = { value: 1 };

  constructor({ logo, glow }: ModelBackdrop, texture: (path: string) => Texture | undefined) {
    const map = logo && texture(logo.map);
    const at = (layer: { at: [number, number] } | undefined) => ({
      value: new Vector2(...(layer?.at ?? [0, 0])),
    });
    const color = (layer: { color: Vec3 } | undefined, level: number) => ({
      value: new Vector3(...(layer?.color ?? [0, 0, 0])).multiplyScalar(level),
    });
    const material = new ShaderMaterial({
      uniforms: {
        uAspect: this.aspect,
        tLogo: { value: map ?? null },
        uLogoAt: at(logo),
        uLogoSize: { value: (logo?.size ?? 1) * LOGO_SCALE },
        uLogoColor: color(map ? logo : undefined, LOGO_LEVEL),
        uGlowAt: at(glow),
        uGlowSize: { value: glow?.size ?? 1 },
        uGlowColor: color(glow, GLOW_LEVEL),
      },
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      vertexShader: /* glsl */ `
uniform float uAspect;
varying vec2 vSight;
void main() {
  // 窄画面里横向至少留一个正方形的范围，徽标不会被切掉太多
  vSight = position.xy * vec2(uAspect, 1.0) * ${HALF_HEIGHT.toFixed(3)} / min(1.0, uAspect);
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`,
      fragmentShader: /* glsl */ `
uniform sampler2D tLogo;
uniform vec2 uLogoAt, uGlowAt;
uniform float uLogoSize, uGlowSize;
uniform vec3 uLogoColor, uGlowColor;
varying vec2 vSight;
void main() {
  vec3 light = vec3(0.0012, 0.0008, 0.0008);
  float away = length((vSight - uGlowAt) / uGlowSize) * 2.0;
  light += uGlowColor * pow(max(0.0, 1.0 - away), 1.5);
  vec2 at = (vSight - uLogoAt) / uLogoSize + 0.5;
  vec2 inside = step(0.0, at) * step(at, vec2(1.0));
  // 往下渐渐隐去
  float fade = smoothstep(0.0, 0.55, at.y);
  light += uLogoColor * texture2D(tLogo, vec2(at.x, 1.0 - at.y)).r * inside.x * inside.y * fade;
  gl_FragColor = vec4(light, 1.0);
  #include <colorspace_fragment>
  // 很暗的渐变加一点噪点，免得出一圈圈的色带
  gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
}`,
    });
    this.mesh = new Mesh(new PlaneGeometry(2, 2), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  fit(aspect: number): void {
    this.aspect.value = aspect;
  }
}
