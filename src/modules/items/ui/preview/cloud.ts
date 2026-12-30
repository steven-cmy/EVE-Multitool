/**
 * 受损星门周围的体积云：从镜头往外一步一步走，累加挡住的和散射出来的光。着色器没有公开，
 * 参数的单位照引擎公开的源码（MIT），颜色怎么从温度来是推断，亮度照游戏截图定。
 */
import {
  type BufferGeometry,
  Data3DTexture,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  OrthographicCamera,
  type PerspectiveCamera,
  PlaneGeometry,
  RedFormat,
  RGFormat,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { OVER } from './effects';
import type { CloudVolume, EffectCloud } from './modelApi';

const volume = (
  data: Uint8Array,
  [w, h, d]: readonly number[],
  format: typeof RedFormat | typeof RGFormat,
) => {
  const texture = new Data3DTexture(data, w, h, d);
  texture.format = format;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
};

/** 云很软，画小一点再放大看不出来 */
const LONGEST = 480;
/** 正上方的太阳和四周的光有多亮 */
const SUN = 0.75;
const ROOM = 0.63;
/** 云里的灯有多亮 */
const LAMPS = 0.11;

const FAR_VERTEX = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

const HULL_VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}`;

export class Cloud {
  /** 最长的一边 */
  readonly length: number;
  /** 画在船后面的那一层 */
  readonly behind: Mesh<BufferGeometry, ShaderMaterial>;
  /** 船和镜头之间的，盖在船上 */
  readonly over: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: false,
    count: 2,
  });
  private readonly march: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly pixel = { value: new Vector2() };
  private readonly size = { value: new Vector2() };
  private seen = '';

  constructor(
    item: EffectCloud,
    { size, cells, shadeSize, shade, thickest }: CloudVolume,
    ramp: Texture,
    center: Vector3,
    solid: (material: ShaderMaterial) => Mesh,
  ) {
    const world = new Matrix4().fromArray(item.matrix);
    const lengths = new Vector3().setFromMatrixScale(world);
    this.length = Math.max(...lengths.toArray());
    const stretch = lengths.clone().divideScalar(this.length);
    const lamp = (i: number) => item.lamps[i];
    const plane = new PlaneGeometry(2, 2);
    this.march = new Mesh(
      plane,
      new ShaderMaterial({
        glslVersion: GLSL3,
        depthTest: false,
        depthWrite: false,
        defines: {
          STEPS: item.steps,
          SUN: SUN.toFixed(2),
          ROOM: ROOM.toFixed(2),
          LAMPS: LAMPS.toFixed(2),
        },
        uniforms: {
          tCloud: { value: volume(cells, size, RGFormat) },
          tShade: { value: volume(shade, shadeSize, RedFormat) },
          tRamp: { value: ramp },
          uInside: { value: world.clone().invert() },
          uCorners: { value: new Matrix4() },
          uFrom: { value: new Vector3() },
          uAhead: { value: new Vector3() },
          uCenter: { value: center },
          uStretch: { value: stretch },
          uDensity: { value: item.density },
          uShade: { value: item.density * thickest * stretch.y },
          uPhase: { value: item.phase },
          uHeat: { value: new Vector3(...item.heat) },
          uAlbedo: { value: new Vector3(...item.albedo) },
          uLampAt: {
            value: [0, 1, 2, 3].map(
              (i) => new Vector4(...(lamp(i)?.position ?? [0, 0, 0]), lamp(i)?.radius ?? 0),
            ),
          },
          uLampColor: {
            value: [0, 1, 2, 3].map(
              (i) => new Vector4(...(lamp(i)?.color ?? [0, 0, 0]), lamp(i)?.inner ?? 0),
            ),
          },
        },
        vertexShader: FAR_VERTEX,
        fragmentShader: /* glsl */ `
precision highp sampler3D;
uniform sampler3D tCloud, tShade;
uniform sampler2D tRamp;
uniform mat4 uInside, uCorners;
uniform vec3 uFrom, uAhead, uCenter, uStretch, uHeat, uAlbedo;
uniform float uDensity, uShade, uPhase;
uniform vec4 uLampAt[4], uLampColor[4];
in vec2 vUv;
layout(location = 0) out vec4 result;
layout(location = 1) out vec4 front;
void main() {
  vec4 aim = uCorners * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 way = normalize(aim.xyz / aim.w - uFrom);
  vec3 from = (uInside * vec4(uFrom, 1.0)).xyz, step3 = mat3(uInside) * way;
  vec3 a = (-0.5 - from) / step3, b = (0.5 - from) / step3;
  vec3 low = min(a, b), high = max(a, b);
  float start = max(0.0, max(low.x, max(low.y, low.z))), end = min(high.x, min(high.y, high.z));
  result = front = vec4(0.0);
  if (end <= start) return;
  float each = (end - start) / float(STEPS);
  // 每个像素错开一点，看不出一层一层的
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float reach = length(step3 * uStretch) * each;
  float facing = way.y;
  float g = uPhase;
  // 到船那么远为止的，盖在船上
  float until = dot(uCenter - uFrom, uAhead) / dot(way, uAhead);
  float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * facing, 1.5) * 0.25;
  float through = 1.0;
  vec3 light = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    float along = start + (float(i) + jitter) * each;
    if (along < until) front = vec4(light, 1.0 - through);
    vec3 at = from + step3 * along;
    vec2 cell = textureLod(tCloud, at + 0.5, 0.0).rg;
    if (cell.r < 0.002) continue;
    float warm = pow(clamp(cell.g * uHeat.y + uHeat.x, 0.0, 1.0), uHeat.z);
    // 颜色带存的是显示值：直接乘的话有两座门散射的光比照进来的还多
    vec3 ramp = textureLod(tRamp, vec2(clamp(warm, 0.004, 0.996), 0.5), 0.0).rgb;
    vec3 albedo = min(vec3(1.0), uAlbedo * pow(ramp, vec3(2.2)));
    vec3 lit = vec3(SUN * phase * exp(-textureLod(tShade, at + 0.5, 0.0).r * uShade) + ROOM * 0.25);
    for (int k = 0; k < 4; k++) {
      if (uLampAt[k].w <= 0.0) continue;
      float away = length(at - uLampAt[k].xyz) / uLampAt[k].w;
      float fall = 1.0 - smoothstep(uLampColor[k].w, 1.0, away);
      lit += LAMPS * uLampColor[k].rgb * fall * fall;
    }
    float kept = exp(-cell.r * uDensity * reach);
    light += through * (1.0 - kept) * albedo * lit;
    through *= kept;
    if (through < 0.01) break;
  }
  result = vec4(light, 1.0 - through);
}`,
      }),
    );
    this.march.frustumCulled = false;
    this.behind = new Mesh(plane, this.layer(0, FAR_VERTEX));
    this.behind.frustumCulled = false;
    // 在天空和背景之后，别的都画在它上面
    this.behind.renderOrder = -0.5;
    this.over = solid(this.layer(1, HULL_VERTEX)) as Mesh<BufferGeometry, ShaderMaterial>;
    this.over.renderOrder = 1;
  }

  /** 把画好的一层铺上去 */
  private layer(which: 0 | 1, vertexShader: string): ShaderMaterial {
    return new ShaderMaterial({
      glslVersion: GLSL3,
      transparent: true,
      depthWrite: false,
      ...OVER,
      ...(which === 1 && { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      uniforms: {
        tMap: { value: this.target.textures[which] },
        uPixel: this.pixel,
        uSize: this.size,
      },
      vertexShader,
      fragmentShader: /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uPixel, uSize;
out vec4 result;
#define gl_FragColor result
void main() {
  vec2 at = gl_FragCoord.xy / uSize;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) sum += texture(tMap, at + uPixel * (vec2(i & 1, i >> 1) * 2.0 - 1.0));
  sum *= 0.25;
  result = vec4(sum.rgb, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  result.a = sum.a;
}`,
    });
  }

  /** 镜头动了才重画 */
  update(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    const size = renderer.getDrawingBufferSize(new Vector2());
    const scale = Math.min(1, LONGEST / Math.max(size.x, size.y));
    const [w, h] = [
      Math.max(1, Math.round(size.x * scale)),
      Math.max(1, Math.round(size.y * scale)),
    ];
    camera.updateMatrixWorld();
    const seen = [w, h, ...camera.matrixWorld.elements, camera.projectionMatrix.elements[0]].join();
    if (seen === this.seen) return;
    this.seen = seen;
    this.target.setSize(w, h);
    this.pixel.value.set(0.75 / w, 0.75 / h);
    this.size.value.copy(size);
    const { uCorners, uFrom, uAhead } = this.march.material.uniforms;
    (uCorners!.value as Matrix4).multiplyMatrices(
      camera.matrixWorld,
      camera.projectionMatrixInverse,
    );
    (uFrom!.value as Vector3).setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(uAhead!.value as Vector3);
    const old = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.march, this.flat);
    renderer.setRenderTarget(old);
  }
}
