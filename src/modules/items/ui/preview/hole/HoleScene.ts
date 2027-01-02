/**
 * 可以转着看的虫洞（three.js / WebGL）：两层漏斗，外层映出这一侧的天空，里层映出对面的天空，再加光晕。
 * 网格、贴图、大小和转动的快慢来自客户端的 wormhole.black 和 shipmass/；着色器读不到，画法是照截图做的近似，
 * 没有热浪扭曲和零星的粒子。坐标单位是公里。
 */
import {
  AdditiveBlending,
  DoubleSide,
  Group,
  Mesh,
  NormalBlending,
  Quaternion,
  ShaderMaterial,
  Spherical,
  type Texture,
  Vector3,
} from 'three';
import { fractalAt } from '../../../../../../scripts/model-preview/noise.mjs';
import { OrbitView } from '../body/OrbitView';
import { readMesh } from '../effects';
import { skyMesh, skyTexture } from '../sky';
import { cubeLookup, missingExtension, textureLookup } from '../textures';
import { UnsupportedError } from '../unsupported';
import {
  BACKGROUND_KEY,
  FUNNEL,
  FUNNEL_MAPS,
  HALO_MAPS,
  HALOS,
  HERE,
  type HoleFiles,
  type HoleLook,
  skyFile,
} from './holeApi';

/** 两层漏斗的大小 */
const OUTER = 225;
/** 里层还要乘晃动那一项，平均 1.375 */
const INNER = 125;
/** 光晕的大小，还要乘剩余质量那一项 */
const HALO = 1.05 * 0.7855 * 25;
/** 剩余质量越少，虫洞越小；光晕缩得慢一些 */
const SHRINK = [1, 0.7, 0.4] as const;
const HALO_GROWTH = [1.1, 1.25, 1.42] as const;
/** 剩余时间越少，晃得越快 */
const HURRY = [0.5, 2, 5] as const;

/** 各区的半径：核心区是里层盖住画面一半以上的范围 */
const CORE_RADIUS = 1.85;
const HALO_RADIUS = 7;

const HOME = 27;
/** 周围的天空压暗，突出核心 */
const DIM = 0.4;
/** 光晕在太空里的朝向，客户端写死的；默认从它的正面看 */
const HALO_TURN = new Quaternion(-0.0853, 0.5835, -0.0618, -0.8053).normalize();
const FRONT = new Vector3(1, 0, 0).applyQuaternion(HALO_TURN);
/** 看天空时的视角宽得多，才看得出整片星云 */
const [NARROW, WIDE] = [30, 75];
const Y = new Vector3(0, 1, 0);
const DEG = Math.PI / 180;

const VERTEX = /* glsl */ `
attribute vec4 tangentDir;
varying vec2 vUv;
varying vec3 vWorld, vNormalDir, vTangentDir;
void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalDir = mat3(modelMatrix) * normal;
  vTangentDir = mat3(modelMatrix) * tangentDir.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FUNNEL_FRAGMENT = /* glsl */ `
uniform samplerCube tSky;
uniform sampler2D tFade, tWaves;
uniform vec2 uOffset;
uniform float uLight;
varying vec2 vUv;
varying vec3 vWorld, vNormalDir, vTangentDir;
void main() {
  vec3 view = normalize(vWorld - cameraPosition);
  vec3 normal = normalize(vNormalDir);
  vec3 tangent = normalize(vTangentDir);
  vec2 wave = (texture2D(tWaves, vUv + uOffset).rg * 2.0 - 1.0) * 0.25;
  normal = normalize(normal + tangent * wave.x + cross(normal, tangent) * wave.y);
  vec3 ray = reflect(view, normal);
  // 和背景一样左右翻转；贴图存的是 sRGB 值
  vec3 sky = pow(textureCube(tSky, vec3(-ray.x, ray.yz)).rgb, vec3(2.2)) * uLight;
  // 亮的地方压一压，云的形状还看得清
  gl_FragColor = vec4(1.0 - exp(-sky), texture2D(tFade, vec2(0.5, clamp(vUv.y, 0.002, 0.998))).a);
  #include <colorspace_fragment>
}`;

const FACING = /* glsl */ `
  float facing = abs(dot(normalize(vNormalDir), normalize(cameraPosition - vWorld)));`;

const STREAKS_FRAGMENT = /* glsl */ `
uniform sampler2D tFirst, tSecond, tMask, tRamp;
uniform float uTime, uGain;
varying vec2 vUv;
varying vec3 vWorld, vNormalDir;
void main() {${FACING}
  // 第三个参数取糊一些的贴图：截图里的细丝是软的
  float level = texture2D(tFirst, vUv * vec2(15.0, 0.79) + fract(vec2(0.015, -0.07) * uTime), 1.5).r
    * texture2D(tSecond, vUv * vec2(12.0, 0.65) + vec2(0.2239, 0.0429) + fract(vec2(-0.015, 0.08) * uTime), 1.5).r
    * texture2D(tMask, vUv).r;
  vec3 ramp = texture2D(tRamp, vec2(clamp(level, 0.02, 0.98), 0.5)).rgb;
  gl_FragColor = vec4(ramp * ramp * level * smoothstep(0.0, 0.6, facing) * uGain, 1.0);
  #include <colorspace_fragment>
}`;

const GLOW_FRAGMENT = /* glsl */ `
uniform sampler2D tFirst, tSecond, tMask;
uniform vec3 uColor;
uniform float uRepeat, uGain;
varying vec2 vUv;
varying vec3 vWorld, vNormalDir;
void main() {${FACING}
  float level = texture2D(tFirst, vUv * vec2(uRepeat, 0.25), 1.0).r
    * texture2D(tSecond, vUv * vec2(4.0, 1.25), 1.0).r;
  float light = level * level * texture2D(tMask, vUv).r * 3.3544 * pow(facing, 1.5);
  gl_FragColor = vec4(uColor * light * uGain, 1.0);
  #include <colorspace_fragment>
}`;

/** 客户端的 TriPerlinCurve */
const wobble = (time: number, seed: number): number =>
  1 + 0.75 * fractalAt(time * 0.5 + seed, 2, 2, 1);

/** 在画面上占多少，都按画面高度算；虫洞一直在画面中间 */
export interface HoleShape {
  core: number;
  halo: number;
}

export class HoleScene extends OrbitView {
  private look!: HoleLook;
  private outer!: Mesh<ReturnType<typeof readMesh>, ShaderMaterial>;
  private inner!: Mesh<ReturnType<typeof readMesh>, ShaderMaterial>;
  private halo = new Group();
  private sky?: Mesh;
  private skyKey = '';
  private haloKey = '';
  /** 晃动走到哪里了；快慢会变，所以自己累计 */
  private phase = 0;
  private before = 0;
  private reach?: HoleShape;
  private through = false;
  /** 贴图按路径留着，换回来不用重做 */
  private readonly made = new Map<string, Texture>();

  constructor(
    host: HTMLElement,
    files: HoleFiles,
    look: HoleLook,
    private readonly events: {
      lost: () => void;
      shape: (shape: HoleShape) => void;
      click: (x: number, y: number) => void;
    },
  ) {
    super(host, events.lost);
    this.renderer.setClearColor(0x000000, 1);
    this.halo.quaternion.copy(HALO_TURN);
    this.scene.add(this.halo);
    this.start({
      home: new Spherical(HOME, 90 * DEG, Math.atan2(FRONT.x, FRONT.z) - 10 * DEG),
      distance: [9, 70],
    });
    this.update(files, look);
  }

  /** 换样子；用到的文件要先下载好 */
  update(files: HoleFiles, look: HoleLook): void {
    const missing = missingExtension(this.renderer, files.textures.values());
    if (missing) {
      this.dispose();
      throw new UnsupportedError(`missing ${missing}`);
    }
    this.look = look;
    const flat = textureLookup(files.textures);
    const cube = cubeLookup(files.textures);
    const keep = (key: string, make: () => Texture | undefined): Texture => {
      const texture = this.made.get(key) ?? make();
      if (!texture) throw new Error(`no texture for ${key}`);
      this.made.set(key, texture);
      return texture;
    };
    const map = (path: string) => keep(path, () => flat(path));
    const refl = (sky: string) => keep(skyFile(sky, 'refl'), () => cube(skyFile(sky, 'refl')));

    const skyKey = look.through ? skyFile(look.sky, 'lowdetail') : BACKGROUND_KEY;
    if (skyKey !== this.skyKey) {
      this.skyKey = skyKey;
      const texture = keep(skyKey, () => skyTexture(files.textures.get(skyKey)!));
      if (this.sky) this.scene.remove(this.sky);
      this.sky = skyMesh(
        texture as ReturnType<typeof skyTexture>,
        new Vector3().setScalar(look.through ? 1 : DIM),
      );
      this.scene.add(this.sky);
    }
    if (!look.through) {
      if (!this.inner) {
        const geometry = readMesh(files.meshes.get(FUNNEL)!, 0, 1);
        const layer = (order: number, light: number) => {
          const material = new ShaderMaterial({
            uniforms: {
              tSky: { value: refl(HERE) },
              tFade: { value: map(FUNNEL_MAPS.fade) },
              tWaves: { value: map(FUNNEL_MAPS.waves) },
              uOffset: { value: [0, 0] },
              uLight: { value: light },
            },
            vertexShader: VERTEX,
            fragmentShader: FUNNEL_FRAGMENT,
            transparent: true,
            blending: NormalBlending,
            side: DoubleSide,
            depthWrite: false,
            depthTest: false,
          });
          const mesh = new Mesh(geometry, material);
          mesh.frustumCulled = false;
          mesh.renderOrder = order;
          this.scene.add(mesh);
          return mesh;
        };
        this.outer = layer(1, 1);
        this.inner = layer(2, 4.5);
      }
      this.inner.material.uniforms.tSky!.value = refl(look.sky);
      if (this.haloKey !== look.size) this.buildHalo(files, look, map);
    }
    for (const mesh of [this.outer, this.inner, this.halo]) if (mesh) mesh.visible = !look.through;
    this.camera.fov = look.through ? WIDE : NARROW;
    this.camera.updateProjectionMatrix();
    // 核心正中映出的是镜头背后那一片：看天空时转过去，先看到的就是它
    if (look.through !== this.through) this.turnAround();
    this.through = look.through;
    this.reach = undefined;
    this.invalidate();
  }

  private buildHalo(files: HoleFiles, { size }: HoleLook, map: (path: string) => Texture): void {
    this.haloKey = size;
    for (const child of [...this.halo.children] as Mesh<
      ReturnType<typeof readMesh>,
      ShaderMaterial
    >[]) {
      child.geometry.dispose();
      child.material.dispose();
      this.halo.remove(child);
    }
    const halo = HALOS[size];
    const [streaks, glow] = halo.areas;
    const add = (area: number, fragmentShader: string, uniforms: ShaderMaterial['uniforms']) => {
      const material = new ShaderMaterial({
        uniforms,
        vertexShader: VERTEX,
        fragmentShader,
        transparent: true,
        blending: AdditiveBlending,
        side: DoubleSide,
        depthWrite: false,
        depthTest: false,
      });
      const mesh = new Mesh(readMesh(files.meshes.get(halo.mesh)!, area, 1), material);
      mesh.quaternion.fromArray(halo.rotation);
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      this.halo.add(mesh);
    };
    add(streaks, STREAKS_FRAGMENT, {
      uTime: this.time,
      tFirst: { value: map(HALO_MAPS.first) },
      tSecond: { value: map(HALO_MAPS[halo.second]) },
      tMask: { value: map(HALO_MAPS.streakMask) },
      tRamp: { value: map(halo.ramp) },
      uGain: { value: halo.brightness * halo.gains[0] },
    });
    add(glow, GLOW_FRAGMENT, {
      tFirst: { value: map(HALO_MAPS.third) },
      tSecond: { value: map(HALO_MAPS.second) },
      tMask: { value: map(HALO_MAPS.glowMask) },
      uColor: { value: halo.color },
      uRepeat: { value: halo.repeat },
      uGain: { value: halo.gains[1] },
    });
  }

  protected override clicked(x: number, y: number): void {
    this.events.click(x, y);
  }

  protected override prepare(): void {
    if (!this.look || this.look.through) return;
    const { mass, age } = this.look;
    const now = this.time.value;
    this.phase += Math.min(0.1, Math.max(0, now - this.before)) * HURRY[age];
    this.before = now;
    // 漏斗的轴一直对着镜头
    const toward = this.camera.position.clone().normalize();
    const turn = new Quaternion().setFromUnitVectors(Y, toward);
    const size = SHRINK[mass];
    const [x, z] = [wobble(this.phase, 3), wobble(this.phase, 47)];
    this.outer.quaternion.copy(turn);
    this.outer.scale.setScalar(OUTER * size);
    this.inner.quaternion.copy(turn);
    this.inner.scale.set(INNER * size * x, INNER * size, INNER * size * z);
    (this.inner.material.uniforms.uOffset!.value as number[])[1] = -((this.phase / 5) % 1);
    const slow = (this.phase / 100) % 1;
    this.outer.material.uniforms.uOffset!.value = [slow, -slow];
    this.halo.scale.setScalar(HALO * HALO_GROWTH[mass] * size);

    const tall = 2 * Math.tan((this.camera.fov / 2) * DEG) * this.camera.position.length();
    const shape = {
      core: (CORE_RADIUS * size * (x + z)) / 2 / tall,
      halo: (HALO_RADIUS * size * HALO_GROWTH[mass]) / HALO_GROWTH[0] / tall,
    };
    const old = this.reach;
    const moved = (key: keyof HoleShape) => !old || Math.abs(old[key] - shape[key]) > 0.001;
    if (moved('core') || moved('halo')) {
      this.reach = shape;
      this.events.shape(shape);
    }
  }

  protected render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  protected resized(): void {}
}
