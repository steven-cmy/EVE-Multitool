/**
 * 亮处的泛光，直接加在离屏画布上。不用 EffectComposer：船体和特效的颜色处理不一样，经过它会变色。
 * 几个数是照渲染图调的。
 */
import {
  AddEquation,
  Camera,
  Color,
  CustomBlending,
  FramebufferTexture,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  type Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OneMinusSrcColorFactor,
  PlaneGeometry,
  ShaderMaterial,
  type Texture,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

/** 比这暗的不发光，按线性的亮度算：受光的浅色船体最亮约 0.8，只让灯和光束泛光 */
const THRESHOLD = 0.8;
const STRENGTH = 0.55;
/** 三层各缩小几倍、糊开多少（最终画面的像素） */
const LEVELS = [
  { shrink: 2, sigma: 3 },
  { shrink: 4, sigma: 9 },
  { shrink: 8, sigma: 24 },
] as const;
/** 发光的东西单独画一遍时在第几层 */
export const GLOW = 1;
/** 单独画的那一遍最亮算到多少：再亮的光晕会盖住周围 */
const BRIGHTEST = 6;
/** 发光的东西单独画过一遍时，画面里别的亮处泛多少光 */
const HULL_SHARE = 0.25;
/** 高斯算到标准差的几倍 */
const REACH = 2.7;
/** 每一点都减掉最边上的那么多，算到头的地方才没有一条边 */
const EDGE = Math.exp(-0.5 * REACH * REACH).toFixed(5);

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const pass = (fragmentShader: string, uniforms: Record<string, unknown>, more: object = {}) =>
  new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: `varying vec2 vUv;\n${fragmentShader}`,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: NoBlending,
    ...more,
  });

const clearColor = new Color();

export class Bloom {
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly camera = new Camera();
  private readonly bright = pass(
    /* glsl */ `
uniform sampler2D tMap;
uniform sampler2D tGlow;
uniform float uGlow;
float mostOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
void main() {
  vec3 color = pow(texture2D(tMap, vUv).rgb, vec3(2.2));
  color *= clamp((mostOf(color) - ${THRESHOLD}) / ${(1 - THRESHOLD).toFixed(3)}, 0.0, 1.0);
  if (uGlow > 0.0) {
    // 发光的东西都在另一遍里，带着自己的颜色。剩下的多半是受光的浅色船体，泛光太多会把板缝洗没
    color *= ${HULL_SHARE.toFixed(2)};
    vec3 glow = texture2D(tGlow, vUv).rgb;
    float most = mostOf(glow);
    if (most > ${THRESHOLD}) {
      glow *= min(most - ${THRESHOLD}, ${BRIGHTEST.toFixed(1)}) / most;
      if (mostOf(glow) > mostOf(color)) color = glow;
    }
  }
  gl_FragColor = vec4(color, 1.0);
}`,
    { tMap: null, tGlow: null, uGlow: 0 },
  );
  private readonly copy = pass(
    `uniform sampler2D tMap;\nvoid main() { gl_FragColor = texture2D(tMap, vUv); }`,
    { tMap: null },
  );
  private readonly blur = pass(
    /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uStep;
uniform float uSigma;
void main() {
  vec3 sum = vec3(0.0);
  float total = 0.0;
  int reach = int(ceil(uSigma * ${REACH.toFixed(1)}));
  for (int i = -reach; i <= reach; i++) {
    float weight = max(0.0, exp(-0.5 * float(i * i) / (uSigma * uSigma)) - ${EDGE});
    sum += texture2D(tMap, vUv + uStep * float(i)).rgb * weight;
    total += weight;
  }
  gl_FragColor = vec4(sum / total, 1.0);
}`,
    { tMap: null, uStep: new Vector2(), uSigma: 1 },
  );
  private readonly add = pass(
    /* glsl */ `
uniform sampler2D tA;
uniform sampler2D tB;
uniform sampler2D tC;
void main() {
  vec3 sum = texture2D(tA, vUv).rgb + texture2D(tB, vUv).rgb + texture2D(tC, vUv).rgb;
  vec3 color = min(pow(sum * ${STRENGTH}, vec3(1.0 / 2.2)), vec3(1.0));
  gl_FragColor = vec4(color, max(color.r, max(color.g, color.b)));
}`,
    { tA: null, tB: null, tC: null },
    {
      transparent: true,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcColorFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
    },
  );
  private size = '';
  private shot?: FramebufferTexture;
  private glow?: WebGLRenderTarget;
  private targets: [WebGLRenderTarget, WebGLRenderTarget][] = [];

  constructor() {
    this.quad.frustumCulled = false;
  }

  /** 先编译好：前三种画在小画布上，最后一种画在画面上 */
  warm(renderer: WebGLRenderer): { object: Object3D; within?: (run: () => void) => void }[] {
    const { geometry } = this.quad;
    const small = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
    const inside = [this.bright, this.copy, this.blur].map((one) => new Mesh(geometry, one));
    return [
      {
        object: new Group().add(...inside),
        within: (run) => {
          renderer.setRenderTarget(small);
          run();
          renderer.setRenderTarget(null);
          small.dispose();
        },
      },
      { object: new Mesh(geometry, this.add) },
    ];
  }

  /**
   * 画布左下角这么大一块，按 CSS 像素；`setViewport`、`setScissor` 要先设成这一块
   * @param glow 把 `GLOW` 这一层再画一遍，不做色调映射，光晕才有灯自己的颜色
   */
  render(
    renderer: WebGLRenderer,
    width: number,
    height: number,
    glow?: { scene: Object3D; camera: Camera },
  ): void {
    const ratio = renderer.getPixelRatio();
    this.resize(Math.floor(width * ratio), Math.floor(height * ratio));
    if (glow) this.drawGlow(renderer, glow.scene, glow.camera);
    this.bright.uniforms.uGlow!.value = glow ? 1 : 0;
    this.bright.uniforms.tGlow!.value = glow ? this.glow!.texture : null;
    const shot = this.shot!;
    renderer.copyFramebufferToTexture(shot);
    const { bright, copy, blur, add } = this;
    // 先全部缩小，再各自糊开：从糊过的再缩小会越糊越宽
    let from: Texture = shot;
    this.targets.forEach(([small], i) => {
      const material = i ? copy : bright;
      material.uniforms.tMap!.value = from;
      this.draw(renderer, material, small);
      from = small.texture;
    });
    LEVELS.forEach(({ shrink, sigma }, i) => {
      const [first, second] = this.targets[i]!;
      const { tMap, uStep, uSigma } = blur.uniforms;
      uSigma!.value = (sigma * ratio) / shrink;
      tMap!.value = first.texture;
      (uStep!.value as Vector2).set(1 / first.width, 0);
      this.draw(renderer, blur, second);
      tMap!.value = second.texture;
      (uStep!.value as Vector2).set(0, 1 / first.height);
      this.draw(renderer, blur, first);
    });
    const [a, b, c] = this.targets.map(([target]) => target.texture);
    add.uniforms.tA!.value = a;
    add.uniforms.tB!.value = b;
    add.uniforms.tC!.value = c;
    this.draw(renderer, add, null);
  }

  private drawGlow(renderer: WebGLRenderer, scene: Object3D, camera: Camera): void {
    const [{ width, height }] = this.targets[0]!;
    this.glow ??= new WebGLRenderTarget(width, height, { type: HalfFloatType });
    const { mask } = camera.layers;
    renderer.getClearColor(clearColor);
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.glow);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    camera.layers.set(GLOW);
    renderer.render(scene, camera);
    camera.layers.mask = mask;
    renderer.setClearColor(clearColor, alpha);
    renderer.setRenderTarget(null);
  }

  private draw(
    renderer: WebGLRenderer,
    material: ShaderMaterial,
    target: WebGLRenderTarget | null,
  ): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.quad, this.camera);
  }

  private resize(width: number, height: number): void {
    const size = `${width}x${height}`;
    if (size === this.size) return;
    this.release();
    this.size = size;
    this.shot = new FramebufferTexture(width, height);
    this.shot.minFilter = this.shot.magFilter = LinearFilter;
    this.targets = LEVELS.map(({ shrink }) => {
      const make = () =>
        new WebGLRenderTarget(
          Math.max(1, Math.round(width / shrink)),
          Math.max(1, Math.round(height / shrink)),
          { type: HalfFloatType, depthBuffer: false },
        );
      return [make(), make()];
    });
  }

  private release(): void {
    this.shot?.dispose();
    this.shot = undefined;
    this.glow?.dispose();
    this.glow = undefined;
    for (const target of this.targets.flat()) target.dispose();
    this.targets = [];
    this.size = '';
  }

  dispose(): void {
    this.release();
    this.quad.geometry.dispose();
    for (const material of [this.bright, this.copy, this.blur, this.add]) material.dispose();
  }
}
