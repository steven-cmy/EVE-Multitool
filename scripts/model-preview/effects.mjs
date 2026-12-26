/**
 * 舰船附带的特效（探照灯、补光灯、光斑、涂装的动态部件）→ 预览要用的平铺清单。纯函数。
 *
 * 客户端里一个特效是一棵树：容器套容器，曲线按绑定去改灯的亮度、贴图的位移，控制器再按航速等条件选曲线。
 * 这里算出停靠、停着、全速三种稳定状态，有跃迁动画的再加上展开、跃迁中和收回三段；会变化的量按时间采样。
 * 粒子不做。位置都是船体没变形时的，`bone` 是跟着哪根骨骼动。
 * 曲线、灯光、变换的算法对照 CCP 公开的 carbonengine/trinity（MIT）。
 */
import { colorOf, colorNamed } from './recipe.mjs';

/** 每秒采样多少次，和每个周期最多多少次 */
const SAMPLE_RATE = 24;
const MAX_SAMPLES = 240;
const PROFILE_SIZE = 32;

// ---- 矩阵和四元数：行向量写法，和客户端一致；数组顺序正好是 three.js 的 Matrix4.fromArray ----

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiply(a, b) {
  const out = new Array(16);
  for (let row = 0; row < 16; row += 4) {
    for (let col = 0; col < 4; col++) {
      out[row + col] =
        a[row] * b[col] +
        a[row + 1] * b[4 + col] +
        a[row + 2] * b[8 + col] +
        a[row + 3] * b[12 + col];
    }
  }
  return out;
}

export function compose(translation, rotation, scaling) {
  const [x, y, z, w] = rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = scaling ?? [1, 1, 1];
  const [tx, ty, tz] = translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

const point = (m, [x, y, z]) =>
  [0, 1, 2].map((i) => x * m[i] + y * m[4 + i] + z * m[8 + i] + m[12 + i]);
const direction = (m, [x, y, z]) => {
  const out = [0, 1, 2].map((i) => x * m[i] + y * m[4 + i] + z * m[8 + i]);
  const length = Math.hypot(...out) || 1;
  return out.map((v) => v / length);
};
const axisLengths = (m) => [0, 4, 8].map((i) => Math.hypot(m[i], m[i + 1], m[i + 2]));

/** 偏航、俯仰、翻滚 → 四元数，先翻滚再俯仰再偏航 */
function euler(yaw, pitch, roll) {
  const [sy, cy, sp, cp, sr, cr] = [yaw, pitch, roll].flatMap((a) => [
    Math.sin(a / 2),
    Math.cos(a / 2),
  ]);
  return [
    cy * sp * cr + sy * cp * sr,
    sy * cp * cr - cy * sp * sr,
    cy * cp * sr - sy * sp * cr,
    cy * cp * cr + sy * sp * sr,
  ];
}

// ---- 曲线 ----

/** 曲线在两端之外怎么延续：1 是循环，其余的都停在端点 */
const CYCLE = 1;

export function sampleCurve(curve, time) {
  const keys = curve.keys ?? [];
  if (keys.length === 0) return 0;
  const value = (key) => key.value ?? 0;
  const at = (key) => key.time ?? 0;
  const first = at(keys[0]);
  const last = at(keys[keys.length - 1]);
  const length = last - first;
  let t = time / (curve.timeScale ?? 1) - (curve.timeOffset ?? 0);
  if (keys.length === 1 || length <= 0) return value(keys[keys.length - 1]);
  const extend = t < first ? curve.extrapolationBefore : t > last ? curve.extrapolationAfter : 0;
  if (extend === CYCLE) t = first + ((((t - first) % length) + length) % length);
  if (t <= first) return value(keys[0]);
  if (t >= last) return value(keys[keys.length - 1]);
  const i = keys.findIndex((key, n) => t >= at(key) && n + 1 < keys.length && t < at(keys[n + 1]));
  const [from, to] = [keys[i], keys[i + 1]];
  const span = at(to) - at(from);
  const s = (t - at(from)) / span;
  const kind = from.interpolation ?? 0;
  if (kind === 0) return value(from);
  if (kind === 1) return value(from) + (value(to) - value(from)) * s;
  const [s2, s3] = [s * s, s * s * s];
  return (
    value(from) * (1 - 3 * s2 + 2 * s3) +
    value(to) * (3 * s2 - 2 * s3) +
    (from.rightTangent ?? 0) * span * (s - 2 * s2 + s3) +
    (to.leftTangent ?? 0) * span * (s3 - s2)
  );
}

/** 控制器和曲线里的算式：只有数字、四则、括号、变量和少数几个函数 */
export function evaluate(expression, variables) {
  const tokens = expression.match(/\d+\.?\d*|[A-Za-z_]\w*|[()+\-*/,]/g) ?? [];
  if (tokens.join('') !== expression.replace(/\s/g, '')) return 0;
  const functions = { min: Math.min, max: Math.max, abs: Math.abs, sin: Math.sin, cos: Math.cos };
  let i = 0;
  const factor = () => {
    const token = tokens[i++];
    if (token === '-') return -factor();
    if (token === '(') {
      const inner = sum();
      i++;
      return inner;
    }
    if (/^\d/.test(token ?? '')) return Number(token);
    if (tokens[i] !== '(') return variables[token] ?? 0;
    i++;
    const args = [];
    while (tokens[i] !== ')' && i < tokens.length) {
      args.push(sum());
      if (tokens[i] === ',') i++;
    }
    i++;
    const run = functions[token] ?? variables[token];
    return typeof run === 'function' ? run(...args) : 0;
  };
  const product = () => {
    let left = factor();
    while (tokens[i] === '*' || tokens[i] === '/') {
      left = tokens[i++] === '*' ? left * factor() : left / factor();
    }
    return left;
  };
  const sum = () => {
    let left = product();
    while (tokens[i] === '+' || tokens[i] === '-') {
      left = tokens[i++] === '+' ? left + product() : left - product();
    }
    return left;
  };
  const result = sum();
  return Number.isFinite(result) ? result : 0;
}

const mix = (a, b, t) => a.map((v, i) => v + ((b[i] ?? 0) - v) * t);
const saturate = (color, amount) => {
  const grey = color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114;
  return amount === 1 ? color : mix([grey, grey, grey, color[3] ?? 1], color, Math.max(0, amount));
};

function curveValue(curve, time, faction) {
  switch (curve._type) {
    case 'Tr2CurveScalar':
      return sampleCurve(curve, time);
    case 'Tr2CurveScalarExpression':
      return evaluate(curve.expression ?? '0', {
        ...curve,
        input: (n) => curveValue(curve.inputs?.[n] ?? {}, time, faction) ?? 0,
      });
    case 'Tr2CurveVector3Expression': {
      const input = (n) => curveValue(curve.inputs?.[n] ?? {}, time, faction) ?? 0;
      return ['X', 'Y', 'Z'].map((axis) =>
        evaluate(curve[`expression${axis}`] ?? '0', { ...curve, input }),
      );
    }
    case 'Tr2CurveVector3':
      return ['x', 'y', 'z'].map((axis) => (curve[axis] ? sampleCurve(curve[axis], time) : 0));
    case 'Tr2CurveEulerRotation':
      return euler(
        ...['yaw', 'pitch', 'roll'].map((axis) =>
          curve[axis] ? sampleCurve(curve[axis], time) : 0,
        ),
      );
    case 'Tr2CurveEulerRotationExpression': {
      const input = (n) => curveValue(curve.inputs?.[n] ?? {}, time, faction) ?? 0;
      const angle = (text) => evaluate(text ?? '0', { ...curve, input });
      return euler(
        angle(curve.expressionYaw),
        angle(curve.expressionPitch),
        angle(curve.expressionRoll),
      );
    }
    case 'Tr2CurveColor':
      return ['r', 'g', 'b', 'a'].map((part) => (curve[part] ? sampleCurve(curve[part], time) : 0));
    case 'Tr2CurveColorMixer': {
      const color = mix(
        curve.color1 ?? [0, 0, 0, 1],
        curve.color2 ?? [0, 0, 0, 1],
        curve.lerpValue ?? 0,
      );
      return saturate(color, curve.saturation ?? 1).map((v) => v * (curve.brightness ?? 1));
    }
    case 'EveChildInheritProperties':
      return faction;
    default:
      // 不认识的曲线不改原来的值
      return undefined;
  }
}

// ---- 特效树 ----

const isObject = (value) => value !== null && typeof value === 'object';

/** 把 `{ _ref }` 换成它指的那个对象；顺带收集曲线组和控制器 */
function link(source) {
  const tree = structuredClone(source);
  const byId = new Map();
  const found = { curveSets: new Set(), controllers: [] };
  const seen = new Set();
  const index = (node) => {
    if (!isObject(node) || seen.has(node)) return;
    seen.add(node);
    if (node._id !== undefined) byId.set(node._id, node);
    for (const child of Object.values(node)) index(child);
  };
  index(tree);
  seen.clear();
  const visit = (node) => {
    if (!isObject(node) || seen.has(node)) return;
    seen.add(node);
    if (node._type === 'TriCurveSet') found.curveSets.add(node);
    if (node._type === 'Tr2Controller') found.controllers.push(node);
    for (const [key, child] of Object.entries(node)) {
      if (isObject(child) && child._ref !== undefined && byId.has(child._ref)) {
        node[key] = byId.get(child._ref);
      }
      visit(node[key]);
    }
  };
  visit(tree);
  return { tree, ...found };
}

function assign(target, attribute, value) {
  if (!target || !attribute) return;
  const [name, part] = attribute.split('.');
  if (!part) {
    // 一个数写进颜色或缩放时，每个分量都是它
    const vector =
      Array.isArray(target[name]) || ['color', 'scaling', 'translation'].includes(name);
    target[name] = vector && !Array.isArray(value) ? [value, value, value, value] : value;
    return;
  }
  const slot = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3 }[part];
  const vector = [...(target[name] ?? [0, 0, 0, 0])];
  vector[slot] = Array.isArray(value) ? (value[slot] ?? 0) : value;
  target[name] = vector;
}

function applyBindings(set, faction) {
  for (const binding of set.bindings ?? []) {
    const from = binding.sourceObject;
    if (!from) continue;
    const [name, part] = (binding.sourceAttribute ?? 'currentValue').split('.');
    let value = from._type === 'EveChildInheritProperties' ? colorNamed(faction, name) : from[name];
    if (part && Array.isArray(value)) value = value[{ x: 0, y: 1, z: 2, w: 3 }[part]];
    if (value === undefined) continue;
    const scale = binding.scale ?? 1;
    const offset = binding.offset ?? [0, 0, 0, 0];
    assign(
      binding.destinationObject,
      binding.destinationAttribute,
      Array.isArray(value)
        ? value.map((v, i) => v * scale + (offset[i] ?? 0))
        : value * scale + (offset[0] ?? 0),
    );
  }
}

function runSet(set, time, faction) {
  const curves = new Set(set.curves ?? []);
  // 有的曲线（例如混色）只挂在绑定上
  for (const { sourceObject, destinationObject } of set.bindings ?? []) {
    for (const node of [sourceObject, destinationObject]) {
      if (/^Tr2Curve/.test(node?._type ?? '')) curves.add(node);
    }
  }
  const update = () => {
    for (const curve of curves) curve.currentValue = curveValue(curve, time, faction);
  };
  update();
  applyBindings(set, faction);
  // 绑定改了混色、算式的输入，再算一遍才是对的
  update();
  applyBindings(set, faction);
}

const keyed = (curve) => {
  if (curve._type === 'Tr2CurveScalar') return [curve];
  if (curve._type === 'Tr2CurveColor') return [curve.r, curve.g, curve.b, curve.a].filter(Boolean);
  return (curve.inputs ?? []).filter((input) => input?.keys);
};
const curveEnd = (curve) => curve.keys?.[curve.keys.length - 1]?.time ?? 0;

/** 曲线组怎么播：循环多久一轮（没有循环的是 0），从哪一刻开始算 */
function playback(set, range) {
  if (range) {
    const [start, end] = [range.startTime ?? 0, range.endTime ?? 0];
    return { start, period: Math.max(0, end - start) };
  }
  const curves = (set.curves ?? []).flatMap(keyed);
  const period = Math.max(
    0,
    ...curves.filter((curve) => curve.extrapolationAfter === CYCLE).map(curveEnd),
  );
  // 只播一遍的已经播完
  const done = Math.max(0, ...curves.map(curveEnd));
  return { start: period > 0 ? Math.ceil(done / period) * period : done, period };
}

/** 起始状态；起始状态立刻转走的，一路跟到停下来的那个。返回经过的每一个 */
function visitedStates(machine, variables) {
  const states = machine.states ?? [];
  let state = machine.startState ?? states[0];
  const visited = state ? [state] : [];
  for (let hop = 0; hop < 4 && state; hop++) {
    const next = (state.transitions ?? []).find(({ condition = '' }) => {
      // 过几秒就转走的只是过程，要的是最后停下来的样子
      if (/^\s*StateTime\(\)\s*>/.test(condition)) return true;
      const test = /^\s*(\w+)\s*(==|!=)?\s*(\d+)?\s*$/.exec(condition);
      if (!test) return false;
      const value = variables[test[1]] ?? 0;
      return test[2] === '==' ? value === Number(test[3]) : value !== Number(test[3] ?? 0);
    });
    const target = states.find((entry) => entry.name === next?.name);
    if (!target) break;
    state = target;
    visited.push(state);
  }
  return visited;
}

/**
 * 一棵特效树在某个航速下的样子。返回的函数把曲线推到某一刻：
 * `period` 是正在推进的那一组的周期，其余的停在各自的起点。
 */
function player(source, faction, speed, stage) {
  const { tree, curveSets, controllers } = link(source);
  const variables = {
    ActivationStrength: 1,
    isDocked: stage.docked ? 1 : 0,
    IsWarping: stage.warping ? 1 : 0,
    ShipSpeed: () => speed,
    ShipMaxSpeed: () => 1,
    shipSpeed: speed,
    shipMaxSpeed: 1,
  };
  const ranges = new Map();
  // 这一组由船体自己的控制器播放，和船体动画放同一段
  for (const set of curveSets) {
    const loop = set.ranges?.find((range) => range.name === stage.range);
    if (set.name === 'ShipStandard' && loop) ranges.set(set, loop);
  }
  const driven = [];
  for (const controller of controllers) {
    for (const machine of controller.stateMachines ?? []) {
      const visited = visitedStates(machine, variables);
      // 改属性的动作（例如显示停靠灯）离开那个状态以后还有效
      for (const action of visited.flatMap((state) => state.actions ?? [])) {
        const [, child] = /^Owner\.objects\["([^"]+)"\]$/.exec(action.path ?? '') ?? [];
        const target = child && tree.objects?.find(({ name }) => name === child);
        if (action._type === 'Tr2ActionSetValue' && target) {
          assign(target, action.attribute, evaluate(action.value ?? '0', variables));
        }
      }
      for (const action of visited.at(-1)?.actions ?? []) {
        if (action._type === 'Tr2ActionAnimateCurveSet' && action.curveSet) {
          driven.push([action.curveSet, evaluate(action.value ?? '0', variables)]);
        } else if (action._type === 'Tr2ActionPlayCurveSet') {
          for (const set of curveSets) {
            if (set.name !== action.curveSetName) continue;
            ranges.set(
              set,
              (set.ranges ?? []).find((range) => range.name === action.rangeName),
            );
          }
        }
      }
    }
  }
  const steered = new Set(driven.map(([set]) => set));
  const playing = [...curveSets].filter(
    (set) => !steered.has(set) && (ranges.has(set) || set.playOnLoad !== false),
  );
  const length = (set) => {
    const { period } = playback(set, ranges.get(set));
    const rate = Math.abs(set.scale ?? 1);
    return rate > 1e-3 && period > 0 ? Number((period / rate).toFixed(4)) : 0;
  };
  const seek = (time = 0, period = 0) => {
    // 前面的绑定会改后面的倍率，推两遍才稳定
    for (let pass = 0; pass < 2; pass++) {
      for (const [set, at] of driven) runSet(set, at, faction);
      for (const set of playing) {
        const { start } = playback(set, ranges.get(set));
        const rate = set.scale ?? 1;
        const moving = period > 0 && length(set) === period ? time * rate : 0;
        runSet(set, start + moving, faction);
      }
    }
  };
  seek();
  return { tree, seek, periods: [...new Set(playing.map(length))].filter((p) => p > 0) };
}

const parametersOf = (effect) =>
  Object.fromEntries(
    [...(effect?.constParameters ?? []), ...(effect?.parameters ?? [])].map((p) => [
      p.name,
      p.value ?? 0,
    ]),
  );
const texturesIn = (effect) =>
  Object.fromEntries((effect?.resources ?? []).map((r) => [r.name, r.resourcePath]));
const optionsOf = (effect) =>
  Object.fromEntries((effect?.options ?? []).map((o) => [o.name, o.value]));
const shaderName = (effect) =>
  (effect?.effectFilePath ?? '').toLowerCase().split('/').pop().replace('.fx', '');

const four = (value, fallback) =>
  Array.isArray(value) ? [0, 1, 2, 3].map((i) => value[i] ?? 0) : fallback;
const three = (value, fallback = [0, 0, 0]) => (four(value, undefined) ?? fallback).slice(0, 3);

/** 一块带贴图的面：两层贴图相乘，再乘遮罩和颜色 */
function layered(effect) {
  const values = parametersOf(effect);
  const maps = texturesIn(effect);
  const options = optionsOf(effect);
  const single = options.DIFFUSE_MAP_COUNT === 'ONE' || !maps.DiffuseMap2;
  return {
    color: three(values.DiffuseColor, [1, 1, 1]),
    // 第一个数是边缘变淡（或变亮）的快慢，第二个是强弱，负数是边缘变淡
    fresnel: four(values.FresnelFactors, [1, -1, 0, 0]).slice(0, 2),
    maps: [maps.DiffuseMap1, single ? undefined : maps.DiffuseMap2, maps.MaskMap].map(
      (map) => map ?? null,
    ),
    transforms: [
      four(values.TextureTransform1, [0, 0, 1, 1]),
      four(values.TextureTransform2, [0, 0, 1, 1]),
      options.MASK_TRANSFORM === 'ON' ? four(values.MaskTransform, [0, 0, 1, 1]) : [0, 0, 1, 1],
    ],
    scrolls: [
      four(values.TextureScroll1, [0, 0, 0, 0]),
      four(values.TextureScroll2, [0, 0, 0, 0]),
      four(values.MaskScroll, [0, 0, 0, 0]),
    ],
  };
}

function glass(effect) {
  const values = parametersOf(effect);
  const maps = texturesIn(effect);
  const map = (name) => maps[name] ?? undefined;
  return {
    glow: three(values.GeneralGlowColor),
    materials: [1, 2, 3, 4].map((n) => ({
      diffuse: three(values[`Mtl${n}DiffuseColor`]),
      fresnel: three(values[`Mtl${n}FresnelColor`]),
      dust: three(values[`Mtl${n}DustDiffuseColor`]),
      gloss: values[`Mtl${n}Gloss`]?.[0] ?? 0.5,
    })),
    textures: Object.fromEntries(
      [
        ['albedo', map('AlbedoMap')],
        ['dirt', map('DirtMap')],
        ['glow', map('GlowMap')],
        ['material', map('MaterialMap')],
        ['normal', map('NormalMap')],
        ['roughness', map('RoughnessMap')],
      ].filter(([, path]) => path),
    ),
  };
}

/** 序列帧：`frames` 是横竖各几格，每秒走完一遍 */
function flipbook(effect) {
  const values = parametersOf(effect);
  const maps = texturesIn(effect);
  const now = values.CurrentTime;
  return {
    maps: [maps.TextureMap, maps.ColorRampMap].map((map) => map ?? null),
    frames: four(values.AtlasInfo, [1, 1, 1, 1]).slice(0, 2),
    at: Array.isArray(now) ? now[0] : (now ?? 0),
    // 没写边缘明暗的整块一样亮
    fresnel: four(values.FresnelFactors, [0, 1, 0, 0]).slice(0, 2),
  };
}

function lightOf(node, matrix, faction) {
  const scale = axisLengths(matrix).reduce((a, b) => a + b, 0) / 3;
  const spot = node._type === 'Tr2SpotLight' || node.isSpotlight;
  const color =
    node._type === 'Tr2FactionLight' && node.selectedColor >= 0
      ? saturate(colorOf(faction, node.selectedColor), node.saturation ?? 1)
      : (node.color ?? [0, 0, 0]);
  // 照的方向是灯自己的 +z
  const turned = multiply(compose(undefined, node.rotation), matrix);
  return {
    position: point(matrix, node.position ?? [0, 0, 0]),
    direction: direction(turned, [0, 0, 1]),
    color: three(color).map((v) => v * (node.brightness ?? 0)),
    radius: (node.radius ?? 0) * scale,
    innerRadius: (node.innerRadius ?? 0) * scale,
    ...(spot && { cone: [node.outerAngle ?? 0, node.innerAngle ?? 0] }),
    ...(node.lightProfilePath && { profile: node.lightProfilePath }),
    ...(node.noiseAmplitude && { noise: [node.noiseAmplitude, node.noiseFrequency ?? 1] }),
  };
}

/** 走一遍树，收集这一刻的灯、光斑和面片 */
function collect(tree, faction, locators, state) {
  const lights = [];
  const flares = [];
  const meshes = [];

  const place = (node, parent) => {
    let base = parent;
    let halo;
    let billboard = false;
    let bone;
    for (const modifier of node.transformModifiers ?? []) {
      if (modifier._type === 'EveChildModifierSRT') {
        base = multiply(compose(modifier.translation, modifier.rotation, modifier.scaling), base);
      } else if (/Halo/.test(modifier._type)) halo = true;
      else if (/AttachToBone/.test(modifier._type)) bone = modifier.boneIndex ?? 0;
      else if (/CameraOrientedRotationConstrained/.test(modifier._type)) billboard = true;
    }
    const own =
      node.translation || node.rotation || node.scaling
        ? compose(node.translation, node.rotation, node.scaling)
        : (node.localTransform ?? IDENTITY);
    const matrix = multiply(own, base);
    return { matrix, halo: halo && direction(matrix, [0, 0, 1]), billboard, bone };
  };

  const addMesh = (node, { matrix, billboard }, own) => {
    const mesh = node.mesh;
    if (!mesh?.geometryResPath) return;
    for (const [kind, blend] of [
      ['additiveAreas', 'add'],
      ['transparentAreas', 'over'],
      ['opaqueAreas', 'solid'],
    ]) {
      for (const area of mesh[kind] ?? []) {
        const name = shaderName(area.effect);
        const at = {
          geometry: mesh.geometryResPath,
          mesh: mesh.meshIndex ?? 0,
          area: area.index ?? 0,
          count: area.count ?? 1,
          matrix,
          blend,
          ...own,
          ...(billboard && { billboard }),
        };
        if (/^ubershader/.test(name))
          meshes.push({ ...at, kind: 'layers', ...layered(area.effect) });
        else if (name === 'quadglassv5') {
          meshes.push({ ...at, kind: 'surface', ...glass(area.effect) });
        } else if (name === 'motionvectorramp') {
          meshes.push({ ...at, kind: 'flipbook', ...flipbook(area.effect) });
        }
      }
    }
  };

  // 藏着的也收进来，标上 shown: false：有的过一会儿才显示，每一刻的清单要对得上
  const walk = (node, parent, halo, from = {}) => {
    if (!node) return;
    if (node._type === 'EveChildSmartLightSet') {
      const hidden = from.shown === false || node.display === false || node.display === 0;
      if (!hidden) {
        smartLights(node, parent, faction, locators, state, { lights, flares, meshes });
      }
      return;
    }
    const at = place(node, parent);
    const facing = at.halo || halo;
    const own = {
      ...from,
      // 先跟骨骼动，再做容器自己的变换：同一根转子骨骼可以平移到另一侧接着转
      ...(at.bone !== undefined && {
        bone: at.bone,
        ...(!same(at.matrix, IDENTITY) && { around: at.matrix }),
      }),
      shown: from.shown !== false && node.display !== false && node.display !== 0,
    };
    if (node._type === 'EveChildQuad') {
      const size = axisLengths(at.matrix);
      flares.push({
        ...own,
        position: at.matrix.slice(12, 15),
        size: size.slice(0, 2),
        color: three(node.color, [1, 1, 1]).map((v) => v * (node.brightness ?? 1)),
        ...(facing && { facing, shrink: true }),
      });
    } else if (node._type === 'EveChildMesh') addMesh(node, at, own);
    for (const light of node.lights ?? []) {
      lights.push({ ...own, ...lightOf(light, at.matrix, faction) });
    }
    for (const child of node.objects ?? []) walk(child, at.matrix, facing, own);
  };
  walk(tree, IDENTITY);
  return { lights, flares, meshes };
}

// ---- 探照灯组：灯的位置在船体配方里，样式在共用的特效里 ----

/** 随航速和跃迁变色；航速的算式给出混多少 */
function speedColor(color, modifiers, faction, { speed, warping, docked }) {
  let out = color;
  const run = (list, strength, called = false) => {
    for (const modifier of list ?? []) {
      if (!called && modifier.active === false && modifier._type.endsWith('Color')) continue;
      if (modifier._type === 'EveSmartLightAttributeModifierExpressionBucket') {
        const amount = evaluate(modifier.expression ?? '0', { shipSpeed: speed, shipMaxSpeed: 1 });
        run(modifier.attributeModifiers, strength * amount);
      } else if (modifier._type === 'EveSmartLightAttributeModifierControllerVariableListener') {
        const on = Boolean({ IsWarping: warping, isDocked: docked }[modifier.variableName]);
        if (on !== Boolean(modifier.invertReceivedValue)) {
          run(modifier.attributeModifiers, strength, on);
        }
      } else if (modifier._type === 'EveSmartLightAttributeModifierColor' && strength > 0) {
        const target = modifier.useFactionColor
          ? colorOf(faction, modifier.factionColor)
          : three(modifier.blendColor);
        out = mix(out, target, strength * (modifier.blendValue ?? 1)).map(
          (v) => v * (1 + strength * ((modifier.brightnessMultiplier ?? 1) - 1)),
        );
      }
    }
  };
  run(modifiers, 1);
  return out;
}

function smartLights(set, parent, faction, locators, state, out) {
  const names = (set.distribution?.placementGenerators ?? []).map((g) =>
    g.locatorSetName?.toLowerCase(),
  );
  const places = names.flatMap((name) => locators.get(name) ?? []);
  const add = (group, inherited) => {
    if (group.display === false) return;
    const own =
      inherited ??
      (group.useFactionColor
        ? colorOf(faction, group.factionColor)
        : three(group.customColor ?? group.color));
    const color = speedColor(own, group.attributeModifiers, faction, state);
    if (group.lightGroups) {
      for (const child of group.lightGroups) add(child, color);
      return;
    }
    // 对着镜头才亮的光斑
    const facing = (group.attributeModifiers ?? []).some(
      (m) => m.useCameraPlacement && m.inversePlacementFormula,
    );
    for (const place of places) {
      const scale = place.scaling ?? [1, 1, 1];
      const bone = place.boneIndex ?? 0;
      const turn = compose(undefined, place.rotation);
      const offset = point(turn, group.staticOffsetTranslation ?? [0, 0, 0]);
      const local = (place.position ?? [0, 0, 0]).map((v, i) => v + offset[i]);
      const at = point(parent, local);
      const ahead = direction(multiply(turn, parent), [0, 1, 0]);
      const largest = Math.max(...scale);
      const level = group.brightness ?? 1;
      if (group._type === 'EveSmartLightQuad') {
        const size = group.staticQuadScale ?? [1, 1, 1];
        out.flares.push({
          bone,
          position: at,
          size: [size[0] * scale[0], size[1] * scale[1]],
          color: color.map((v) => v * level),
          ...(facing && { facing: ahead }),
        });
      } else if (/(Point|Spot)Light$/.test(group._type)) {
        out.lights.push({
          bone,
          position: at,
          direction: ahead,
          color: color.map((v) => v * level),
          radius: (group.radius ?? 0) * largest,
          innerRadius: (group.innerRadius ?? 0) * largest,
          ...(group._type.includes('Spot') && {
            cone: [group.outerAngle ?? 0, group.innerAngle ?? 0],
          }),
        });
      } else if (group._type === 'EveSmartLightMesh' && group.mesh?.geometryResPath) {
        const size = (group.staticOffsetScale ?? [1, 1, 1]).map((v, i) => v * scale[i]);
        for (const area of group.mesh.additiveAreas ?? []) {
          out.meshes.push({
            bone,
            geometry: group.mesh.geometryResPath,
            mesh: group.mesh.meshIndex ?? 0,
            area: area.index ?? 0,
            count: area.count ?? 1,
            matrix: multiply(compose(local, place.rotation, size), parent),
            blend: 'add',
            billboard: true,
            kind: 'layers',
            ...layered(area.effect),
            color,
          });
        }
      }
    }
  };
  for (const group of set.lightGroups ?? []) add(group);
}

// ---- 汇总 ----

const round = (value) =>
  typeof value === 'number'
    ? Number(value.toPrecision(5))
    : Array.isArray(value)
      ? value.map(round)
      : isObject(value)
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, round(v)]))
        : value;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** 四舍五入后看不出差别 */
function close(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= 1e-5 * Math.max(Math.abs(a), Math.abs(b));
  }
  if (!isObject(a) || !isObject(b)) return false;
  for (const key in a) if (!close(a[key], b[key])) return false;
  return true;
}

/** 会循环变化的量另存一份：`{ 名称: { period, values } }` */
function withLoops(play, read) {
  play.seek();
  const items = read();
  for (const period of play.periods) {
    const count = Math.min(MAX_SAMPLES, Math.max(8, Math.round(period * SAMPLE_RATE)));
    const frames = Array.from({ length: count }, (_, i) => {
      play.seek((period * i) / count, period);
      return read();
    });
    for (const list of ['lights', 'flares', 'meshes']) {
      items[list].forEach((item, n) => {
        for (const field of Object.keys(item)) {
          if (field === 'loops') continue;
          const values = frames.map((frame) => frame[list][n]?.[field]);
          if (values.every((value) => close(value, values[0]))) continue;
          item.loops = { ...item.loops, [field]: { period, values: values.map(round) } };
        }
      });
    }
  }
  play.seek();
  return items;
}

const dark = (color) => color.every((v) => Math.abs(v) < 1e-4);
const unseen = (item) =>
  (item.shown === false && !item.loops?.shown?.values.some(Boolean)) ||
  (!item.loops &&
    ((item.color && dark(item.color)) || item.radius === 0 || item.fresnel?.[1] === 0));

/** 船体配方里直接写的发光面片（例如纪念涂装的全息图案），两种状态一样 */
function planesOf(hull, faction, groups) {
  const lights = [];
  const meshes = [];
  for (const set of hull.planeSets ?? []) {
    if (!groups.has(set.visibilityGroup ?? 'primary')) continue;
    for (const item of set.items ?? []) {
      const base = colorOf(faction, item.colorType).map((v) => v * (item.intensity ?? 1));
      const color = saturate(base, item.saturation ?? 1).slice(0, 3);
      const scaling = item.scaling ?? [1, 1, 1];
      // 这里前两个数是缩放，后两个是偏移，和面片着色器的顺序相反
      const swap = (value) => {
        const [sx, sy, x, y] = four(value, [1, 1, 0, 0]);
        return [x, y, sx, sy];
      };
      meshes.push({
        geometry: null,
        mesh: 0,
        area: 0,
        count: 1,
        matrix: compose(item.position, item.rotation, scaling),
        blend: 'add',
        kind: 'layers',
        color,
        fresnel: [0, -1],
        maps: [set.layer1MapResPath, set.layer2MapResPath, set.maskMapResPath].map(
          (map) => map ?? null,
        ),
        transforms: [swap(item.layer1Transform), swap(item.layer2Transform), [0, 0, 1, 1]],
        scrolls: [
          four(item.layer1Scroll, [0, 0, 0, 0]),
          four(item.layer2Scroll, [0, 0, 0, 0]),
          [0, 0, 0, 0],
        ],
      });
      const turn = compose(item.position, item.rotation);
      for (const light of item.lights ?? []) {
        lights.push({
          position: point(turn, light.translation ?? [0, 0, 0]),
          direction: direction(turn, [0, 0, 1]),
          color: saturate(color, light.saturation ?? 1)
            .slice(0, 3)
            .map((v) => v * (light.intensity ?? 1)),
          radius: (light.outerScaleMultiplier ?? 1) * Math.max(...scaling),
          innerRadius: (light.innerScaleMultiplier ?? 1) * Math.max(...scaling),
        });
      }
    }
  }
  return { lights, meshes };
}

/** 船体配方里要加载的特效文件；配方写的是 .red，客户端里是 .black */
export const effectPaths = (hull, groups) => [
  ...new Set(
    (hull.childSets ?? [])
      .filter((set) => groups.has(set.visibilityGroup ?? 'primary'))
      .flatMap((set) => set.items ?? [])
      .map((item) => item.redFilePath.replace(/\.red$/i, '.black')),
  ),
];

/** 船体配方里的灯位：组名和具体名称都不分大小写 */
const locatorsOf = (hull) =>
  new Map(
    (hull.locatorSets ?? [])
      .flatMap((set) => [set, ...(set.locatorSets ?? [])])
      .map((set) => [set.name?.toLowerCase(), set.locators ?? []]),
  );

/** 灯的颜色从上一个状态过渡过来用多少秒，和客户端灯组的 crossFadeDuration 一样 */
const CROSS_FADE = 2.5;
const FADING = ['color', 'size', 'radius', 'fresnel'];

/** 只播一遍的那一段：开头是 `from` 的样子，慢慢变成 `to` 的。两份清单逐项对应 */
function crossFade(from, to, duration) {
  const count = Math.min(MAX_SAMPLES, Math.round(duration * SAMPLE_RATE));
  const at = (item, field, i) => {
    const loop = item[field] === undefined ? undefined : item.loops?.[field];
    return loop ? loop.values[Math.floor((i * loop.values.length) / count)] : item[field];
  };
  // 按别的周期变的量对不上这一段的时刻，直接用新的
  const fits = (item, field) =>
    !item.loops?.[field] || Math.abs(item.loops[field].period - duration) < 1e-3;
  return to.map((item, n) => {
    const old = from[n];
    const loops = { ...item.loops };
    for (const field of FADING) {
      if (item[field] === undefined || !fits(item, field) || !fits(old, field)) continue;
      const pairs = Array.from({ length: count }, (_, i) =>
        [old, item].map((v) => at(v, field, i)),
      );
      if (pairs.every(([a, b]) => close(a, b))) continue;
      const values = pairs.map(([a, b], i) => {
        const t = Math.min(1, (i * duration) / count / CROSS_FADE);
        const eased = t * t * (3 - 2 * t);
        return round(Array.isArray(b) ? mix(a, b, eased) : a + (b - a) * eased);
      });
      loops[field] = { period: duration, values };
    }
    return Object.keys(loops).length > 0 ? { ...item, loops } : item;
  });
}

/**
 * 停靠、停着、全速三种样子；有跃迁动画的再加上跃迁的三段。停着时给一点点航速，否则警灯这类按航速调快慢的会停在半亮。
 * @param trees 解码后的特效
 * @param clips 骨骼动画的片段（见 rig.mjs），没有动画的不传
 */
export function effectsOf(trees, hull, faction, groups, clips = {}) {
  const locators = locatorsOf(hull);
  const planes = planesOf(hull, faction, groups);
  const at = (speed, range = 'NormalLoop', warping = false, docked = false) => {
    const all = { lights: [...planes.lights], flares: [], meshes: [...planes.meshes] };
    for (const source of trees) {
      const play = player(source, faction, Math.max(speed, 0.01), { range, warping, docked });
      const items = withLoops(play, () =>
        collect(play.tree, faction, locators, { speed, warping, docked }),
      );
      for (const list of ['lights', 'flares', 'meshes']) all[list].push(...items[list]);
    }
    return all;
  };
  const tidy = (all) =>
    Object.fromEntries(
      Object.entries(all).map(([list, items]) => [
        list,
        items
          .filter((item) => !unseen(item))
          .map(({ shown, ...item }) => round(item.loops?.shown ? { ...item, shown } : item)),
      ]),
    );
  const faded = (from, to, { duration }) =>
    Object.fromEntries(
      Object.entries(to).map(([list, items]) => [list, crossFade(from[list], items, duration)]),
    );
  return {
    docked: tidy(at(0, 'NormalLoop', false, true)),
    still: tidy(at(0)),
    moving: tidy(at(1)),
    ...(clips.toWarp &&
      clips.warp &&
      clips.toNormal && {
        toWarp: tidy(faded(at(0, 'Normal2Warp'), at(1, 'Normal2Warp', true), clips.toWarp)),
        warp: tidy(at(1, 'WarpLoop', true)),
        toNormal: tidy(faded(at(1, 'Warp2Normal', true), at(0, 'Warp2Normal'), clips.toNormal)),
      }),
  };
}

/** 信息窗口刚打开时的灯光：一圈灯边转边亮起来 */
export const INTRO_FILE = 'res:/dx9/scene/showinfo/showinfowindow_lightrig_01a.black';

/** 每秒采样 `rate` 次：`light` 是亮度（0 到 1），`turn` 是离最后停下的位置还差的角度（弧度） */
export function introOf(rig) {
  const curves = (rig.curveSets ?? []).flatMap((set) => set.curves ?? []);
  const light = curves.find((curve) => curve.name === 'BrightnessForStatics');
  const yaw = curves.find((curve) => curve.yaw)?.yaw;
  if (!light || !yaw) return undefined;
  const length = Math.max(curveEnd(light), curveEnd(yaw));
  const last = sampleCurve(yaw, length);
  const times = Array.from({ length: Math.ceil(length * SAMPLE_RATE) + 1 }, (_, i) =>
    Math.min(length, i / SAMPLE_RATE),
  );
  return {
    rate: SAMPLE_RATE,
    light: times.map((time) => round(Math.max(0, sampleCurve(light, time)))),
    turn: times.map((time) => round(sampleCurve(yaw, time) - last)),
  };
}

/** 灯具的配光曲线：从光束中心（0）到正后方（末尾）的亮度，取贴图里 32 格那一级 */
export function lightProfile(body) {
  const dds = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const width = dds.getUint32(16, true);
  if (dds.getUint32(84, true) !== 111 || dds.getUint32(12, true) !== 1) {
    throw new Error('unexpected light profile format');
  }
  let offset = 128;
  let size = width;
  for (; size > PROFILE_SIZE; size >>= 1) offset += size * 2;
  return Array.from({ length: PROFILE_SIZE }, (_, i) => {
    const bits = dds.getUint16(offset + Math.floor((i * size) / PROFILE_SIZE) * 2, true);
    const exponent = (bits >> 10) & 31;
    const fraction = (bits & 1023) / 1024;
    return round(exponent ? 2 ** (exponent - 15) * (1 + fraction) : 2 ** -14 * fraction);
  });
}
