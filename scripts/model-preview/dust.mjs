/**
 * 老式粒子（在处理器上算的那种：飘雪、黑烟、烟花、残骸的火）→ 预览要用的一份。纯函数。
 * 发射、受力照 CCP 公开的 carbonengine/trinity（MIT）的 Tr2DynamicEmitter、Tr2ParticleSystem；
 * 着色器没有公开，参数的用途是对着文件里的取值和贴图推的。
 */
import { four } from './math.mjs';

/** 引擎自己认识的几个量，和配方里各种写法的名字 */
const NAMES = [
  ['size', /^size/i],
  ['spin', /^(spin|rotation)$/i],
  ['turn', /^(spinVel|rotationVelocity)$/i],
  ['tile', /^atlas(ID)?$/i],
  ['shift', /^(uvOffsets?|offset)$/i],
];
const STANDARD = ['life', undefined, undefined, 'mass'];
const kindOf = ({ customName, elementType }) =>
  customName
    ? NAMES.find(([, pattern]) => pattern.test(customName))?.[0]
    : STANDARD[elementType ?? 0];

/** 一次发射里各个量的范围：`[最小, 最大]`，每个最多四个数 */
function rangesOf(generators) {
  const ranges = {};
  for (const generator of generators) {
    const kind = kindOf(generator);
    if (!kind || !/^Tr2Random(Uniform|Integer)/.test(generator._type)) continue;
    ranges[kind] = [generator.minRange, generator.maxRange].map((v) => four(v, [0, 0, 0, 0]));
    if (generator._type.includes('Integer')) ranges[kind].push([1, 1, 1, 1]);
  }
  return ranges;
}

/** 从球面、两头之间冒出来的；没写的量照引擎的默认值 */
function shapeOf(generators) {
  const one = generators.find(({ _type }) => /ShapeAttributeGenerator$/.test(_type));
  if (!one) return undefined;
  const zero = [0, 0, 0];
  const still = [0, 0, 0, 1];
  const ends = one._type === 'Tr2CapsuleShapeAttributeGenerator';
  return {
    at: ends ? [one.positionStart ?? zero, one.positionEnd ?? zero] : [one.position ?? zero],
    turned: ends ? [one.rotationStart ?? still, one.rotationEnd ?? still] : [one.rotation ?? still],
    phi: [one.minPhi ?? 0, one.maxPhi ?? 360],
    theta: [one.minTheta ?? 0, one.maxTheta ?? 360],
    radius: [one.minRadius ?? 0, one.maxRadius ?? 0],
    exponent: one.distributionExponent ?? 1,
    speed: [one.minSpeed ?? 0, one.maxSpeed ?? 0],
    carry: one.parentVelocityFactor ?? 1,
  };
}

/** 有哪个量没有生成器，引擎就一颗都不发射 */
const complete = (system, generators) =>
  (system.elements ?? []).every(({ elementType, customName }) =>
    customName
      ? generators.some((generator) => generator.customName === customName)
      : elementType === 1 || elementType === 2
        ? generators.some(({ _type }) => /ShapeAttributeGenerator$/.test(_type))
        : generators.some((generator) => kindOf(generator) === STANDARD[elementType ?? 0]),
  );

/** 粒子组的编号：同一个对象总是同一个号，别的粒子往里加东西时用 */
const numbers = new WeakMap();
let last = 0;
const numberOf = (system) => {
  if (!numbers.has(system)) numbers.set(system, ++last);
  return numbers.get(system);
};

/** 往哪一组里发射；写得不全的没有 */
export function sourceOf(emitter) {
  const system = emitter.particleSystem;
  const generators = emitter.generators ?? [];
  const shape = shapeOf(generators);
  if (emitter._type !== 'Tr2DynamicEmitter' || !system || !shape) return undefined;
  if (!complete(system, generators)) return undefined;
  return {
    into: numberOf(system),
    rate: emitter.rate ?? 0,
    ...(emitter.maxParticles >= 0 && { most: emitter.maxParticles }),
    ranges: rangesOf(generators),
    shape,
  };
}

/** 不发射、照模型里的顶点摆好的那种 */
export function stillEmitters(tree) {
  const found = new Set();
  const seen = new Set();
  const visit = (node) => {
    if (node === null || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node._type === 'Tr2StaticEmitter' && node.geometryResourcePath) found.add(node);
    for (const child of Object.values(node)) visit(child);
  };
  visit(tree);
  return [...found];
}

/** @param points 见 `decodeStill`：配方里第几号的量写在第几组贴图坐标里 */
export function grainsOf({ particleSystem }, points) {
  const at = (name) =>
    (particleSystem?.elements ?? []).find(({ customName }) => customName === name)?.usageIndex ?? 0;
  const [size, spin, color] = ['size', 'rotation', 'color'].map(at);
  return points.map(({ position, extra }) => ({
    at: position,
    size: extra[size]?.[0] ?? 1,
    spin: extra[spin]?.[0] ?? 0,
    color: four(extra[color], [1, 1, 1, 1]),
  }));
}

const vector = (value, fallback) => (Array.isArray(value) ? value.slice(0, 3) : fallback);
const FORCES = {
  drag: ({ drag = 0.1 }) => ({ kind: 'drag', by: drag }),
  fluid: ({ drag = 1 }) => ({ kind: 'fluid', by: drag }),
  direct: ({ force }) => ({ kind: 'direct', by: vector(force, [1, 1, 1]) }),
  attractor: ({ magnitude = 1, position }) => ({
    kind: 'attractor',
    by: magnitude,
    at: vector(position, [0, 0, 0]),
  }),
  vortex: ({ magnitude = 1, position, axis }) => ({
    kind: 'vortex',
    by: magnitude,
    at: vector(position, [0, 0, 0]),
    axis: vector(axis, [0, 1, 0]),
  }),
  spring: ({ springConstant = 0, position }) => ({
    kind: 'spring',
    by: springConstant,
    at: vector(position, [0, 0, 0]),
  }),
  turbulence: ({ amplitude, frequency, noiseLevel = 3, noiseRatio = 0.5 }) => ({
    kind: 'turbulence',
    by: vector(amplitude, [1, 1, 1]),
    often: four(frequency, [1, 1, 1, 1]),
    layers: noiseLevel,
    ratio: noiseRatio,
  }),
};
const FORCE_NAMES = {
  Tr2ParticleDragForce: 'drag',
  EveParticleDragForce: 'drag',
  Tr2ParticleFluidDragForce: 'fluid',
  Tr2ParticleDirectForce: 'direct',
  EveParticleDirectForce: 'direct',
  Tr2ParticleAttractorForce: 'attractor',
  Tr2ParticleVortexForce: 'vortex',
  Tr2ParticleSpring: 'spring',
  Tr2ParticleTurbulenceForce: 'turbulence',
};

const valuesOf = (effect) =>
  Object.fromEntries(
    [...(effect.constParameters ?? []), ...(effect.parameters ?? [])].map((p) => [
      p.name,
      Array.isArray(p.value) ? p.value : [p.value ?? 0, 0, 0, 0],
    ]),
  );
const named = (list, key) => Object.fromEntries((list ?? []).map((one) => [one.name, one[key]]));

/** 一两层贴图的方片，和按时间放的序列帧 */
const SPRITES = ['1layerdynv2', '2layerdynmaskv2', '2layermask', '2layermodulatev2'];
const FILMS = ['motionvector', 'motionvectorramp'];

/**
 * 一团图案乘一层纹路，颜色写在每一颗上。只加亮：贴图的透明通道是满的，当成盖住后面会露出方块。
 * 推断，只有光明之子的云用它。
 */
function modulated(common, value, maps) {
  const level = value('modulate', [1, 1, 1, 1])[0];
  const pair = (name, fallback) => value(name, fallback).slice(0, 2);
  return {
    ...common,
    kind: 'sprite',
    maps: [maps.TexMapLayer1 ?? null, maps.TexMapLayer2 ?? null, null],
    grid: 1,
    sharp: 1,
    colors: [1, 2, 3].map(() => [level, level, level, 0]),
    middle: 0.5,
    tint: value('SpriteColor', [1, 1, 1, 1]),
    ready: true,
    scales: [
      pair('Layer2TexCoordModifier', [1, 1, 0, 0]),
      pair('Layer1TexCoordModifier', [1, 1, 0, 0]),
    ],
    speeds: [
      [0, 0],
      [0, 0],
    ],
  };
}

function lookOf(area, blend) {
  const { effect } = area;
  const shader = (effect?.effectFilePath ?? '').toLowerCase().split('/').pop().replace('.fx', '');
  if (!SPRITES.includes(shader) && !FILMS.includes(shader)) return undefined;
  const values = valuesOf(effect);
  const maps = named(effect.resources, 'resourcePath');
  const options = named(effect.options, 'value');
  const value = (name, fallback) => four(values[name], fallback);
  const common = {
    blend,
    /** 大小跟不跟着节点放大 */
    scaled: value('UseWorldScale', [0, 0, 0, 0])[0] > 0,
    /** 沿速度方向拉长：每米每秒多长 */
    stretch: value('VelocityStretch', [0, 0, 0, 0])[0],
  };
  const colors = ['Color1', 'Color2', 'Color3'].map((name) => value(name, [1, 1, 1, 1]));
  const middle = value('ColorMidpoint', [0.5, 0, 0, 0])[0];
  if (FILMS.includes(shader) && values.Frames) {
    // 立体贴图：厚度方向是时间，颜色条横着是活了多久
    return {
      ...common,
      kind: 'volume',
      maps: [maps.TextureMap ?? null, maps.GradientMap ?? null],
      colors,
      middle,
    };
  }
  if (FILMS.includes(shader)) {
    const ramped = Boolean(maps.ColorRampMap) && options.COLOR_RAMP !== 'COLOR_BY_VALUE';
    const hot = options.COLOR_RAMP === 'COLOR_RAMP_2_RAMPS' && maps.SelfIlluminationGradientMap;
    const atlas = value('AtlasInfo', [1, 1, 1, 0]);
    return {
      ...common,
      kind: 'film',
      maps: [
        maps.TextureMap ?? null,
        ramped ? maps.ColorRampMap : null,
        maps.GradientMap ?? null,
        hot || null,
      ],
      grid: atlas.slice(0, 2).map((n) => Math.max(1, Math.round(n))),
      /** 从前几格里随机挑一格开始；放完一遍接着从头放的 */
      starts: atlas[2],
      looped: atlas[3] > 0,
      /** 贴图的明暗换算到颜色条的哪里、多亮；相邻两格之间贴图挪多远 */
      range: value('Colors', [0, 1, 1, 0]),
      glow: hot ? value('SelfIllumination', [0, 0, 0, 0]) : [0, 0, 0, 0],
      opacity: value('Colors2', [0, 0, 0, 1])[3],
      ...(!ramped && { colors, middle }),
    };
  }
  const factors = value('SpriteFactors', [0, 0, 0, 1]);
  if (shader === '2layermodulatev2') return modulated(common, value, maps);
  const mask = shader !== '1layerdynv2';
  const pair = (name, fallback) => value(name, fallback).slice(0, 2);
  const bright = value('Brightness', [1, 0, 0, 0])[0];
  return {
    ...common,
    kind: 'sprite',
    maps: [
      mask ? maps.MaskMap : maps.TexMapLayer1,
      mask ? maps.TexMapLayer1 : null,
      mask ? maps.TexMapLayer2 : null,
    ].map((map) => map ?? null),
    /** 一张图里横竖各几格 */
    grid: mask ? 1 : Math.max(1, Math.round(factors[3])),
    /** 两层贴图相乘以后的对比：越大越只剩最亮的地方。没写的按一半算（对着 Permafrost 的雪和受损星门的火定的） */
    sharp: factors[2] > 0 ? factors[2] : 0.5,
    colors: colors.map((color) => color.map((v, i) => (i < 3 ? v * bright : v))),
    middle,
    tint: value('SpriteColor', [1, 1, 1, 1]),
    /** 颜色已经乘过透明度：透明度是 0 的只加亮。从头到尾都没有透明度的也这样算，不然看不见 */
    ready:
      value('SpriteFactors2', [0, 0, 0, 0])[3] > 0 ||
      Math.max(...colors.map((color) => color[3])) * value('SpriteColor', [1, 1, 1, 1])[3] < 0.02,
    scales: [
      pair('Layer1TexCoordModifier', [1, 1, 0, 0]),
      pair('Layer2TexCoordModifier', [1, 1, 0, 0]),
    ],
    speeds: [pair('Layer1TexCoordSpeed', [0, 0, 0, 0]), pair('Layer2TexCoordSpeed', [0, 0, 0, 0])],
  };
}

/** 边长 1 的方片不用下载模型 */
const PLAIN_SHEET = /\/unit_?plane\.gr2$/i;

/**
 * @param node `EveChildParticleSystem`
 * @param burst 把显卡粒子的发射器写成 `ParticleEmitter`，`position` 在这里不起作用
 * @returns 没有这种粒子的是 undefined
 */
export function dustOf(node, matrix, burst) {
  const { mesh } = node;
  // 自己不画、只往外喷烟和火花的没有模型，例如烟花升空的头
  const system = mesh?.instanceGeometryResource ?? node.particleSystems?.[0];
  const emitters = (node.particleEmitters ?? []).map(sourceOf).filter(Boolean);
  if (system?._type !== 'Tr2ParticleSystem' && emitters.length === 0) return undefined;
  const looks = [
    ['additiveAreas', 'add'],
    ['transparentAreas', 'over'],
  ].flatMap(([list, blend]) => (mesh?.[list] ?? []).map((area) => lookOf(area, blend)));
  const shed = (emitter) => {
    if (!emitter) return undefined;
    return /^Tr2Gpu/.test(emitter._type)
      ? {
          ...burst(emitter),
          carry: emitter.inheritVelocity ?? 1,
          density: emitter.emissionDensity ?? 0,
          densest: emitter.maxEmissionDensity ?? 10000,
        }
      : sourceOf(emitter);
  };
  const still = (node.particleEmitters ?? []).flatMap(({ grains }) => grains ?? []);
  const geometry = mesh?.geometryResPath;
  const drawn = looks.filter(Boolean);
  const death = shed(system?.emitParticleOnDeathEmitter);
  const along = shed(system?.emitParticleDuringLifeEmitter);
  // 只在星门跃出时用的那种不画，也不用算；没写最多几颗的是 0，一颗都不会有
  const empty = !system?.maxParticleCount || (drawn.length === 0 && !death && !along);
  if (empty && !emitters.some(({ into }) => !system || into !== numberOf(system))) return undefined;
  return {
    matrix,
    geometry: !geometry || PLAIN_SHEET.test(geometry) ? null : geometry,
    mesh: mesh?.meshIndex ?? 0,
    area: 0,
    count: 1,
    number: system ? numberOf(system) : 0,
    round: node._round ?? 0,
    most: system?.maxParticleCount ?? 0,
    sorted: system?.requiresSorting === true,
    // 没有寿命这一项的一直在
    ages:
      system?.applyAging !== false &&
      (system?.elements ?? []).some(
        ({ customName, elementType = 0 }) => !customName && elementType === 0,
      ),
    moves: system?.updateSimulation !== false,
    forces: (system?.applyForce === false ? [] : (system?.forces ?? [])).flatMap((force) => {
      const name = FORCE_NAMES[force._type];
      return name ? [FORCES[name](force)] : [];
    }),
    emitters,
    death,
    along,
    ...(still.length > 0 && { still }),
    looks: drawn,
  };
}
