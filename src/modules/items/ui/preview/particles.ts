/**
 * 烟和火花。发射的数量、速度、寿命、颜色和受力都来自客户端配方，大小和颜色随时间怎么变照客户端公开的算式；
 * 出生的位置和湍流的着色器没有公开，是按参数推的。
 */
import {
  AddEquation,
  BufferAttribute,
  type Camera,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  type Texture,
  Vector3,
} from 'three';
import { carried, type Follow, nowOf, OUTPUT } from './effects';
import type { ParticleEmitter } from './modelApi';

/** 同时最多画多少颗；再多的不发射 */
const MOST = 6000;
/** 一步最多推多久，切到别的页面再回来时不会一下子冒出一大团 */
const LONGEST_STEP = 0.1;
/** 贴图里横着排了几张图 */
const TILES = 8;
/** 客户端把湍流的频率除以这个数再用 */
const TURBULENCE_LENGTH = 4096;

/** 一颗的大小；`age` 是活过的比例，`seed` 是它自己的随机数 */
export const particleSize = (
  [start, middle, end]: ParticleEmitter['sizes'],
  variance: number,
  age: number,
  seed: number,
): number => {
  const left = 1 - age;
  const size = start * left * left + middle * 2 * age * left + end * age * age;
  return size * (1 + variance * seed);
};

/** 一颗的颜色，四个颜色平分一生；`midpoint` 越小前面几段过得越快 */
export const particleColor = (
  colors: readonly number[],
  midpoint: number,
  age: number,
): [number, number, number, number] => {
  const early = Math.min(0.99, Math.max(0.001, 1 - (midpoint - Math.floor(midpoint))));
  const at = Math.min(2.9999, 3 * age ** (Math.log(early) / Math.log(0.5)));
  const from = Math.floor(at);
  const channel = (i: number) => {
    const a = colors[from * 4 + i]!;
    return a + (colors[from * 4 + 4 + i]! - a) * (at - from);
  };
  return [channel(0), channel(1), channel(2), channel(3)];
};

interface Particle {
  source: ParticleEmitter;
  position: Vector3;
  velocity: Vector3;
  /** 吸引点现在的位置 */
  pull?: Vector3;
  age: number;
  life: number;
  seed: number;
  depth: number;
}

const between = ([low, high]: [number, number], t: number): number => low + (high - low) * t;
const push = new Vector3();
const side = new Vector3();
const other = new Vector3();

/** 所有的颗粒，按时间往前推 */
export class ParticleField {
  readonly alive: Particle[] = [];
  /** 每个发射器攒着的不足一颗的部分 */
  private readonly owed = new Map<ParticleEmitter, number>();

  constructor(private readonly random: () => number = Math.random) {}

  /** @param at 特效这一段走到第几秒 */
  step(emitters: readonly ParticleEmitter[], at: number, dt: number, follow?: Follow): void {
    let kept = 0;
    for (const particle of this.alive) {
      particle.age += dt;
      if (particle.age >= particle.life) continue;
      this.move(particle, dt);
      this.alive[kept++] = particle;
    }
    this.alive.length = kept;
    for (const emitter of emitters) {
      const now = nowOf(emitter, at);
      if (now.shown === false || !(now.rate > 0)) continue;
      const total = (this.owed.get(emitter) ?? 0) + now.rate * dt;
      const count = Math.floor(total);
      this.owed.set(emitter, total - count);
      for (let i = 0; i < count && this.alive.length < MOST; i++) this.emit(now, dt, follow);
    }
  }

  private emit(source: ParticleEmitter, dt: number, follow?: Follow): void {
    const { random } = this;
    const life = between(source.life, random());
    if (!(life > 0)) return;
    const position = new Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1)
      .normalize()
      .multiplyScalar(source.radius * Math.cbrt(random()))
      .add(push.fromArray(source.position));
    // 在内外两个角度之间的一圈里挑一个方向
    const axis = push.fromArray(source.direction);
    side.set(0, 1, 0);
    if (Math.abs(axis.y) > 0.9) side.set(1, 0, 0);
    side.cross(axis).normalize();
    other.crossVectors(axis, side);
    const lean = Math.min(Math.PI, between(source.angles, random()));
    const turn = random() * Math.PI * 2;
    const velocity = new Vector3()
      .addScaledVector(axis, Math.cos(lean))
      .addScaledVector(side, Math.sin(lean) * Math.cos(turn))
      .addScaledVector(other, Math.sin(lean) * Math.sin(turn));
    const pull = source.attractor && new Vector3(...source.attractor.position);
    if (follow) {
      const moved = carried(source, follow);
      position.applyMatrix4(moved);
      velocity.transformDirection(moved);
      pull?.applyMatrix4(moved);
    }
    velocity.multiplyScalar(between(source.speed, random()));
    const particle: Particle = {
      source,
      position,
      velocity,
      pull,
      // 同一步里发射的错开一点，不会一层一层的
      age: Math.min(life * 0.99, random() * dt),
      life,
      seed: random(),
      depth: 0,
    };
    this.carry(particle, particle.age);
    this.alive.push(particle);
  }

  private move(particle: Particle, dt: number): void {
    const { source, position, velocity, pull } = particle;
    if (pull) {
      push.subVectors(pull, position);
      const far = push.length();
      if (far > 1e-3) velocity.addScaledVector(push, (source.attractor!.strength * dt) / far);
    }
    velocity.y -= source.gravity * dt;
    if (source.turbulence > 0) {
      const scale = (source.frequency / TURBULENCE_LENGTH) * Math.PI * 2;
      const { x, y, z } = position;
      const phase = particle.seed * 6;
      const force = source.turbulence * dt;
      velocity.x += force * Math.sin(y * scale + phase) * Math.cos(z * scale * 1.7 + phase);
      velocity.y += force * Math.sin(z * scale + phase * 2) * Math.cos(x * scale * 1.7 + phase);
      velocity.z += force * Math.sin(x * scale + phase * 3) * Math.cos(y * scale * 1.7 + phase);
    }
    velocity.multiplyScalar(Math.exp(-source.drag * dt));
    this.carry(particle, dt);
  }

  private carry({ source, position, velocity }: Particle, dt: number): void {
    position.addScaledVector(velocity, dt);
    if (source.drift) position.addScaledVector(push.fromArray(source.drift), dt);
  }
}

/** 把颗粒画成对着镜头的方片，远的先画 */
export class Particles {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly field = new ParticleField();
  private readonly attributes: Record<'at' | 'look' | 'tint' | 'motion', InstancedBufferAttribute>;
  private last?: number;

  constructor(atlas: Texture) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(Float32Array.of(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0), 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = 0;
    const make = (size: number) => {
      const made = new InstancedBufferAttribute(new Float32Array(MOST * size), size);
      made.setUsage(DynamicDrawUsage);
      return made;
    };
    this.attributes = { at: make(3), look: make(3), tint: make(4), motion: make(3) };
    for (const [name, value] of Object.entries(this.attributes)) geometry.setAttribute(name, value);
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        uniforms: { tAtlas: { value: atlas } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        // 贴图里透明度是 0 的只加亮，不遮后面
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        vertexShader: /* glsl */ `
attribute vec3 at;
/** 大小、转角、第几张图 */
attribute vec3 look;
attribute vec4 tint;
/** 沿速度方向拉长多少 */
attribute vec3 motion;
varying vec2 vCorner;
varying float vTile;
varying vec4 vTint;
void main() {
  vec4 view = modelViewMatrix * vec4(at, 1.0);
  vec2 along = (modelViewMatrix * vec4(motion, 0.0)).xy;
  float stretch = length(along);
  vec2 axis = stretch > 1e-4 ? along / stretch : vec2(cos(look.y), sin(look.y));
  view.xy += axis * position.x * 0.5 * (look.x + stretch) + vec2(-axis.y, axis.x) * position.y * 0.5 * look.x;
  vCorner = position.xy * 0.5 + 0.5;
  vTile = look.z;
  vTint = tint;
  gl_Position = projectionMatrix * view;
}`,
        fragmentShader: /* glsl */ `
uniform sampler2D tAtlas;
varying vec2 vCorner;
varying float vTile;
varying vec4 vTint;
void main() {
  // 离边半格，免得取到旁边那张
  vec2 at = vec2((vTile + clamp(vCorner.x, 0.01, 0.99)) / ${TILES.toFixed(1)}, vCorner.y);
  // 贴图已经乘过透明度，配方里的颜色没有：很多颜色在透明度是 0 时还有数值
  gl_FragColor = texture2D(tAtlas, at) * vec4(vTint.rgb * vTint.a, vTint.a);
  ${OUTPUT}
}`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  get busy(): boolean {
    return this.field.alive.length > 0;
  }

  /**
   * @param at 特效这一段走到第几秒
   * @param seconds 一直往前走的时间
   */
  update(
    emitters: readonly ParticleEmitter[],
    at: number,
    seconds: number,
    camera: Camera,
    follow?: Follow,
  ): void {
    const dt = Math.min(LONGEST_STEP, Math.max(0, seconds - (this.last ?? seconds)));
    this.last = seconds;
    if (dt === 0 || (emitters.length === 0 && !this.busy)) return;
    this.field.step(emitters, at, dt, follow);
    this.write(camera);
  }

  private write(camera: Camera): void {
    const { alive } = this.field;
    const ahead = camera.getWorldDirection(push);
    for (const particle of alive) particle.depth = particle.position.dot(ahead);
    const { at, look, tint, motion } = this.attributes;
    const order = alive.slice().sort((a, b) => b.depth - a.depth);
    order.forEach(({ source, position, velocity, age, life, seed }, i) => {
      const spent = age / life;
      const spin = Math.max(0, source.spin);
      const stretch = Math.max(0, -source.spin);
      at.setXYZ(i, position.x, position.y, position.z);
      look.setXYZ(
        i,
        particleSize(source.sizes, source.variance, spent, seed),
        (seed * 2 - 1) * Math.PI + (seed > 0.5 ? spin : -spin) * age,
        source.tile,
      );
      tint.setXYZW(i, ...particleColor(source.colors, source.midpoint, spent));
      motion.setXYZ(i, velocity.x * stretch, velocity.y * stretch, velocity.z * stretch);
    });
    this.mesh.geometry.instanceCount = order.length;
    for (const attribute of Object.values(this.attributes)) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, order.length * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}
