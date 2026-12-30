/**
 * 舰船附带的特效（探照灯、补光灯、光斑、涂装的动态部件）→ 预览要用的平铺清单。纯函数。
 *
 * 客户端里一个特效是一棵树：容器套容器，曲线按绑定去改灯的亮度、贴图的位移，控制器再按航速等条件选曲线。
 * 预览里由 live.mjs 让它一直运行，每一刻读一次清单；`effectsOf` 只算停着的样子，会变化的量按时间采样，给系内地图打包用。
 * 粒子只收在显卡上算的那种（多数舰船的烟）和星门的光束，较早的那种其余的不做；沿路线走的光点另外一份清单。位置都是船体没变形时的，`bone` 是跟着哪根骨骼动。
 * 曲线、灯光、变换的算法对照 CCP 公开的 carbonengine/trinity（MIT）。
 */
import { cloudOf } from './cloud.mjs';
import { ownBone } from './bones.mjs';
import { evaluate, randomFor } from './expression.mjs';
import { colorOf, colorNamed } from './recipe.mjs';
import { dustOf } from './dust.mjs';
import { glowsOf } from './glows.mjs';
import { sheetReader } from './sheets.mjs';
import { compose, direction, four, IDENTITY, mix, multiply, point, saturate } from './math.mjs';

export { compose, evaluate, multiply };

/** 每秒采样多少次，和每个周期最多多少次 */
const SAMPLE_RATE = 24;
const MAX_SAMPLES = 240;
const PROFILE_SIZE = 32;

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

/** 曲线在两端之外怎么延续：循环、来回、沿两端的斜率直线延伸，其余的都停在端点 */
const CYCLE = 1;
const MIRROR = 2;
const LINEAR = 3;

export function sampleCurve(curve, time) {
  const keys = curve.keys ?? [];
  if (keys.length === 0) return 0;
  const value = (key) => key.value ?? 0;
  const at = (key) => key.time ?? 0;
  const first = at(keys[0]);
  const last = at(keys[keys.length - 1]);
  const length = last - first;
  let t = time / (curve.timeScale ?? 1) - (curve.timeOffset ?? 0);
  if (curve.extrapolationBefore === LINEAR && t < first) {
    return value(keys[0]) - (first - t) * (keys[0].leftTangent ?? 0);
  }
  if (curve.extrapolationAfter === LINEAR && t > last) {
    const end = keys[keys.length - 1];
    return value(end) + (t - last) * (end.rightTangent ?? 0);
  }
  if (keys.length === 1 || length <= 0) return value(keys[keys.length - 1]);
  const extend = t < first ? curve.extrapolationBefore : t > last ? curve.extrapolationAfter : 0;
  if (extend === CYCLE) t = first + ((((t - first) % length) + length) % length);
  if (extend === MIRROR) {
    const into = Math.abs(t - first) % (2 * length);
    t = first + Math.min(into, 2 * length - into);
  }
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

/** 曲线的算式里能用的：自己的几个输入值，这一刻，和接在它前面的曲线 */
const termsKept = new WeakMap();
function termsOf(curve, time, faction) {
  let terms = termsKept.get(curve);
  if (!terms) {
    // 每一刻都要用，只搭一次。曲线自己的字段从原型上读，绑定改过以后读到的是新的
    const inputAt = (n, at) => curveValue(curve.inputs?.[Math.round(n)] ?? {}, at, faction) ?? 0;
    terms = Object.assign(
      Object.create(curve),
      randomFor(curve._seed ?? curve._id ?? curve._order ?? 0),
      {
        time: 0,
        input: (n) => inputAt(n, terms.time),
        inputAt,
      },
    );
    termsKept.set(curve, terms);
  }
  terms.time = time / (curve.timeScale ?? 1);
  return terms;
}

export function curveValue(curve, time, faction) {
  switch (curve._type) {
    case 'Tr2CurveScalar':
      return sampleCurve(curve, time);
    case 'Tr2CurveScalarExpression':
      return evaluate(curve.expression ?? '0', termsOf(curve, time, faction));
    case 'Tr2CurveVector3Expression': {
      const terms = termsOf(curve, time, faction);
      return ['X', 'Y', 'Z'].map((axis) => evaluate(curve[`expression${axis}`] ?? '0', terms));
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
      const terms = termsOf(curve, time, faction);
      const angle = (text) => evaluate(text ?? '0', terms);
      return euler(
        angle(curve.expressionYaw),
        angle(curve.expressionPitch),
        angle(curve.expressionRoll),
      );
    }
    case 'Tr2CurveColor': {
      const [r, g, b] = ['r', 'g', 'b']
        .map((part) => (curve[part] ? sampleCurve(curve[part], time) : 0))
        // 有的曲线记的是线性值，写给参数之前要换算
        .map((v) => (curve.srgbOutput ? Math.max(0, v) ** (1 / 2.2) : v));
      return [r, g, b, curve.a?.keys?.length ? sampleCurve(curve.a, time) : 1];
    }
    case 'Tr2CurveColorMixer': {
      const color = mix(
        curve.color1 ?? [0, 0, 0, 1],
        curve.color2 ?? [0, 0, 0, 1],
        curve.lerpValue ?? 0,
      );
      return saturate(color, curve.saturation ?? 1).map((v) => v * (curve.brightness ?? 1));
    }
    case 'TriPerlinCurve': {
      const { alpha = 1.1, beta = 2, N = 3, speed = 1, scale = 1, offset = 0 } = curve;
      return curve.fractal && scale * curve.fractal(time * speed, alpha, beta, N) + offset;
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

/** 把 `{ _ref }` 换成它指的那个对象；顺带收集曲线组，和控制器各挂在哪个节点上 */
export function link(source) {
  const tree = structuredClone(source);
  const byId = new Map();
  const curveSets = new Set();
  const controllers = [];
  const owners = new Map();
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
    if (/^Tr2Curve/.test(node._type ?? '')) node._order = seen.size;
    if (node._type === 'TriCurveSet') curveSets.add(node);
    if (node._type === 'Tr2Controller') controllers.push(node);
    for (const [key, child] of Object.entries(node)) {
      if (isObject(child) && child._ref !== undefined && byId.has(child._ref)) {
        node[key] = byId.get(child._ref);
      }
      visit(node[key]);
    }
    for (const controller of Array.isArray(node.controllers) ? node.controllers : []) {
      owners.set(controller, node);
    }
  };
  visit(tree);
  return {
    tree,
    curveSets,
    controllers: controllers.map((controller) => ({
      controller,
      owner: owners.get(controller) ?? tree,
    })),
  };
}

/** 控制器动作里的路径，例如 `Owner.objects["Docked"].lights[0]`；中途找不到的是 undefined */
export function targetOf(owner, path) {
  if (!/^Owner(?:\.\w+|\["[^"]*"\]|\[\d+\])*$/.test(path)) return undefined;
  let target = owner;
  for (const [, property, name, index] of path.matchAll(/\.(\w+)|\["([^"]*)"\]|\[(\d+)\]/g)) {
    if (property) target = target[property];
    else if (!Array.isArray(target)) return undefined;
    else target = index ? target[index] : target.find((entry) => entry?.name === name);
    if (!isObject(target)) return undefined;
  }
  return target;
}

const SLOTS = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3 };

/** `value.y` → `['value', 'y']`；没有点的只有一段 */
const attributeParts = new Map();
function partsOf(attribute) {
  let parts = attributeParts.get(attribute);
  if (!parts) {
    const dot = attribute.indexOf('.');
    parts = dot < 0 ? [attribute] : [attribute.slice(0, dot), attribute.slice(dot + 1)];
    attributeParts.set(attribute, parts);
  }
  return parts;
}

/** 同一个数，或者每一项都一样的一排数 */
function unchanged(old, value) {
  if (Object.is(old, value)) return true;
  if (!Array.isArray(old) || !Array.isArray(value) || old.length !== value.length) return false;
  for (let i = 0; i < old.length; i++) if (!Object.is(old[i], value[i])) return false;
  return true;
}

/** 对象 → 用到它的结果；对象一改，这些结果就要重算 */
const readers = new WeakMap();
/** `targets` 里有一个改了，`result.stale` 就变成 true */
function watch(targets, result) {
  for (const target of targets) {
    if (!readers.has(target)) readers.set(target, []);
    readers.get(target).push(result);
  }
  return result;
}

/** 特效树里的值只从这里改 */
export function assign(target, attribute, value) {
  if (!target || !attribute) return;
  const [name, part] = partsOf(attribute);
  const old = target[name];
  let next = value;
  if (part !== undefined) {
    next = [...(old ?? [0, 0, 0, 0])];
    const slot = SLOTS[part];
    next[slot] = Array.isArray(value) ? (value[slot] ?? 0) : value;
  } else if (
    !Array.isArray(value) &&
    // 一个数写进颜色或缩放时，每个分量都是它
    (Array.isArray(old) || ['color', 'scaling', 'translation'].includes(name))
  ) {
    next = [value, value, value, value];
  }
  if (unchanged(old, next)) return;
  target[name] = next;
  touched(target);
}

/** 告诉用到它的结果：它变了 */
function touched(target) {
  for (const result of readers.get(target) ?? []) {
    result.stale = true;
    // 上级也要知道下面有变化
    for (let part = result; part && !part.changed; part = part.above) part.changed = true;
  }
}

/** 树里每个对象现在的数值；调用返回的函数就全部改回来 */
export function remember(tree) {
  const kept = [];
  const seen = new Set();
  const visit = (node) => {
    if (!isObject(node) || seen.has(node)) return;
    seen.add(node);
    if (!Array.isArray(node)) kept.push([node, { ...node }]);
    for (const child of Object.values(node)) visit(child);
  };
  visit(tree);
  return () => {
    for (const [node, values] of kept) {
      let moved = false;
      for (const name of Object.keys(node)) {
        if (unchanged(node[name], values[name])) continue;
        if (name in values) node[name] = values[name];
        else delete node[name];
        moved = true;
      }
      if (moved) touched(node);
    }
  };
}

function applyBindings(set, faction) {
  for (const binding of set.bindings ?? []) {
    const from = binding.sourceObject;
    if (!from) continue;
    const [name, part] = partsOf(binding.sourceAttribute ?? 'currentValue');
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

/** 一组里的曲线；每一刻都要用，只找一遍 */
const curvesOf = new WeakMap();
export function curvesIn(set) {
  const known = curvesOf.get(set);
  if (known) return known;
  const curves = new Set(set.curves ?? []);
  // 有的曲线（例如混色）只挂在绑定上
  for (const { sourceObject, destinationObject } of set.bindings ?? []) {
    for (const node of [sourceObject, destinationObject]) {
      if (/^Tr2Curve/.test(node?._type ?? '')) curves.add(node);
    }
  }
  curvesOf.set(set, curves);
  return curves;
}

/** 这一组算的时候会读到的对象：曲线和它们的输入、绑定自己（倍率也会被别的绑定改）和它的来源 */
function readBy(set) {
  const found = new Set([set]);
  const add = (value) => {
    if (!isObject(value) || found.has(value)) return;
    found.add(value);
    for (const child of Object.values(value)) add(child);
  };
  for (const curve of curvesIn(set)) add(curve);
  for (const binding of set.bindings ?? []) {
    found.add(binding);
    if (binding.sourceObject) found.add(binding.sourceObject);
  }
  return found;
}

/** 曲线组上次算到哪一刻，和从那以后有没有别的东西动过它读的、写的对象 */
const runs = new WeakMap();
function runOf(set) {
  let run = runs.get(set);
  if (!run) {
    const written = (set.bindings ?? []).map((binding) => binding.destinationObject);
    run = {
      read: watch(readBy(set), { stale: true }),
      written: watch(new Set(written.filter(isObject)), { stale: true }),
    };
    runs.set(set, run);
  }
  return run;
}

export function runSet(set, time, faction) {
  const run = runOf(set);
  // 绑定改了混色、算式的输入，再算一遍才是对的
  for (let pass = 0; pass < 2; pass++) {
    // 时刻没变，读的和写的也没人动过：再算还是一样
    if (Object.is(run.time, time) && !run.read.stale && !run.written.stale) return;
    run.time = time;
    run.read.stale = false;
    for (const curve of curvesIn(set)) curve.currentValue = curveValue(curve, time, faction);
    applyBindings(set, faction);
    run.written.stale = false;
  }
}

export const keyed = (curve) => {
  if (curve._type === 'Tr2CurveScalar') return [curve];
  if (curve._type === 'Tr2CurveColor') return [curve.r, curve.g, curve.b, curve.a].filter(Boolean);
  return (curve.inputs ?? []).filter((input) => input?.keys);
};
export const curveEnd = (curve) => curve.keys?.[curve.keys.length - 1]?.time ?? 0;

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
    ...curves.filter((curve) => curve.extrapolationAfter === MIRROR).map((c) => 2 * curveEnd(c)),
  );
  // 只播一遍的已经播完
  const done = Math.max(0, ...curves.map(curveEnd));
  return { start: period > 0 ? Math.ceil(done / period) * period : done, period };
}

/** 最多跟着状态机走多少步 */
const MOST_HOPS = 40;

/**
 * 从起始状态一路跟到停下来的那个；又走回来的，就停在走回来的那个。
 * @param enter 每进一个状态时调用，动作可能会改后面条件用的变量
 */
export function restingState(machine, variables, enter) {
  const states = machine.states ?? [];
  let state = machine.startState ?? states[0];
  const visited = new Set();
  for (let hop = 0; state && hop <= MOST_HOPS; hop++) {
    enter(state);
    if (visited.has(state)) break;
    visited.add(state);
    const next = (state.transitions ?? []).find(
      ({ condition = '' }) => condition.trim() === '' || evaluate(condition, variables) !== 0,
    );
    const target = next && states.find(({ name }) => name === next.name);
    if (!target) break;
    state = target;
  }
  return state;
}

/** 在停下来的状态里待了多久：算很久 */
const SETTLED = 1e6;

/** 控制器条件里的变量和函数。看停下来以后的样子时，在一个状态里待了多久都算很久 */
export const variablesOf = (controller, known) => ({
  ShaderQuality: () => 3,
  StateTime: () => SETTLED,
  CurveSetTime: () => 0,
  AnimationTime: () => 0,
  IsAnimationPlaying: () => 0,
  KillCount: () => 0,
  Random: (low) => low,
  ...Object.fromEntries(
    (controller.variables ?? []).map(({ name, defaultValue }) => [name, defaultValue ?? 0]),
  ),
  // 完好的船
  ShieldDamage: 1,
  ArmorDamage: 1,
  HullDamage: 1,
  ...known,
});

/** 游戏告诉控制器的：航速、跃迁、停靠 */
const inputsOf = ({ speed, warping, docked, size }) => ({
  ActivationStrength: 1,
  isDocked: docked ? 1 : 0,
  IsWarping: warping ? 1 : 0,
  ShipSpeed: () => speed,
  ShipMaxSpeed: () => 1,
  shipSpeed: speed,
  shipMaxSpeed: 1,
  BoundingSphereRadius: () => size,
});

/** 根节点自己的位置不算，换成船体配方里摆的；标了不用的除外 */
export function settle(tree, { translation, rotation, scaling }) {
  if (tree.useSRT === false) return;
  tree.translation = translation ?? [0, 0, 0];
  tree.rotation = rotation ?? [0, 0, 0, 1];
  tree.scaling = scaling ?? [1, 1, 1];
}

/** 星门启动、关闭的那组曲线 */
const GATE_CURVES = 'Structure_Gate';
/** 这几组和船体动画的哪一段同名就在哪一段播；`WarpLoop` 时另外播 `Warp` */
const STAGE_CURVES = ['NormalLoop', 'Normal2Warp', 'WarpLoop', 'Warp2Normal'];

/**
 * 有的曲线组由船体自己的控制器按名字播放，和船体动画放同一段。
 * @returns 在播的那一段，`range` 是空的播整组；不由船体播的是 undefined
 */
export function hullRange(set, { range: stage, gateOff }, active) {
  const named = (name) => ({ range: set.ranges?.find((range) => range.name === name) });
  if (set.name === 'ShipStandard') return named(stage).range && named(stage);
  // 默认是启动而且连着目的地的样子
  if (set.name === GATE_CURVES) return named(gateOff ? 'Inactive' : 'Active_Linked');
  // 有启动动画的，平时就是启动的样子
  if (stage === 'NormalLoop' && active) return set.name === 'ActiveLoop' ? {} : undefined;
  if (set.name === 'Warp') return stage === 'WarpLoop' ? {} : undefined;
  return STAGE_CURVES.includes(set.name) && set.name === stage ? {} : undefined;
}

/**
 * 一棵特效树停下来以后的样子：控制器直接走到停下来的那个状态。
 * `seek` 把曲线推到某一刻：`period` 是正在推进的那一组的周期，其余的停在各自的起点。
 * @param placed 解码后的特效（`tree`），和它摆在船体的哪里
 * @param stage 航速、跃迁、停靠，和船体动画放哪一段；`variables` 是打开的活动给控制器的值
 */
function player({ tree: source, event, ...place }, faction, stage) {
  const { tree, curveSets, controllers } = link(source);
  settle(tree, place);
  /** 正在播的段；`range` 是空的播整组 */
  const ranges = new Map();
  const active = [...curveSets].some(({ name }) => name === 'ActiveLoop');
  for (const set of curveSets) {
    const played = hullRange(set, stage, active);
    if (played) ranges.set(set, played);
  }
  /** 由控制器给出位置的 */
  const driven = new Map();
  for (const { controller, owner } of controllers) {
    const variables = variablesOf(controller, { ...inputsOf(stage), ...stage.variables });
    const names = new Set((controller.variables ?? []).map(({ name }) => name));
    // 改属性的动作（例如显示停靠灯）离开那个状态以后还有效
    const enter = (state) => {
      for (const action of state.actions ?? []) {
        if (action._type !== 'Tr2ActionSetValue') continue;
        const value = evaluate(action.value ?? '0', variables);
        const name = action.path ?? action.destination?.name;
        if (names.has(name)) {
          variables[name] = value;
          continue;
        }
        const target = action.path ? targetOf(owner, action.path) : action.destination;
        assign(target, action.attribute, value);
      }
    };
    for (const machine of controller.stateMachines ?? []) {
      // 播放的动作只在停下来的那个状态里有效
      for (const action of restingState(machine, variables, enter)?.actions ?? []) {
        if (action._type === 'Tr2ActionAnimateCurveSet' && action.curveSet) {
          driven.set(action.curveSet, evaluate(action.value ?? '0', variables));
        } else if (action._type === 'Tr2ActionPlayCurveSet') {
          for (const set of curveSets) {
            if (set.name !== action.curveSetName) continue;
            ranges.set(set, {
              range: (set.ranges ?? []).find(({ name }) => name === action.rangeName),
            });
          }
        }
      }
    }
  }

  const playing = [...curveSets].filter(
    (set) => !driven.has(set) && (ranges.has(set) || set.playOnLoad !== false),
  );
  const length = (set) => {
    const { period } = playback(set, ranges.get(set)?.range);
    const rate = Math.abs(set.scale ?? 1);
    return rate > 1e-3 && period > 0 ? Number((period / rate).toFixed(4)) : 0;
  };
  const seek = (time = 0, period = 0) => {
    // 前面的绑定会改后面的倍率，推两遍才稳定
    for (let pass = 0; pass < 2; pass++) {
      for (const [set, value] of driven) runSet(set, value, faction);
      for (const set of playing) {
        const { start } = playback(set, ranges.get(set)?.range);
        const moved = period > 0 && length(set) === period ? time : 0;
        runSet(set, start + moved * (set.scale ?? 1), faction);
      }
    }
  };

  seek();
  return {
    tree,
    event,
    seek,
    periods: [...new Set(playing.map(length))].filter((p) => p > 0),
  };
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
const shaderNames = new Map();
const shaderName = (effect) => {
  const path = effect?.effectFilePath ?? '';
  let name = shaderNames.get(path);
  if (name === undefined) {
    name = path.toLowerCase().split('/').pop().replace('.fx', '');
    shaderNames.set(path, name);
  }
  return name;
};

const three = (value, fallback = [0, 0, 0]) => (four(value, undefined) ?? fallback).slice(0, 3);

/** 一块带贴图的面：两三层贴图相乘，再乘遮罩和颜色。遮罩排在第三，第三层排在最后 */
function layered(effect) {
  const values = parametersOf(effect);
  const maps = texturesIn(effect);
  const options = optionsOf(effect);
  const single = options.DIFFUSE_MAP_COUNT === 'ONE' || !maps.DiffuseMap2;
  const triple = options.DIFFUSE_MAP_COUNT === 'THREE';
  return {
    color: three(values.DiffuseColor, [1, 1, 1]),
    // 第一个数是边缘变淡（或变亮）的快慢，第二个是强弱，负数是边缘变淡
    fresnel: four(values.FresnelFactors, [1, -1, 0, 0]).slice(0, 2),
    maps: [
      maps.DiffuseMap1,
      single ? undefined : maps.DiffuseMap2,
      maps.MaskMap,
      triple ? maps.DiffuseMap3 : undefined,
    ].map((map) => map ?? null),
    transforms: [
      four(values.TextureTransform1, [0, 0, 1, 1]),
      four(values.TextureTransform2, [0, 0, 1, 1]),
      options.MASK_TRANSFORM === 'ON' ? four(values.MaskTransform, [0, 0, 1, 1]) : [0, 0, 1, 1],
      triple ? four(values.TextureTransform3, [0, 0, 1, 1]) : [0, 0, 1, 1],
    ],
    scrolls: [
      four(values.TextureScroll1, [0, 0, 0, 0]),
      four(values.TextureScroll2, [0, 0, 0, 0]),
      four(values.MaskScroll, [0, 0, 0, 0]),
      triple ? four(values.TextureScroll3, [0, 0, 0, 0]) : [0, 0, 0, 0],
    ],
  };
}

/** 光雾：四个数和船体配方里的光雾一样，依次是往中间收多少、亮度、中间光源的大小和亮度 */
function hazeOf(effect) {
  const values = parametersOf(effect);
  const [falloff, level, size, bright] = four(values.HazeData, [6, 1, 0.2, 2]);
  return {
    color: three(values.HazeColor, [1, 1, 1]).map((v) => v * level),
    falloff,
    source: [size, bright],
    onHull: true,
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

/** 冒烟、冒火花的地方；没写的量在客户端里都是 0 */
function emitterOf(source, matrix) {
  const scale = source.scaledByParent
    ? axisLengths(matrix).reduce((sum, length) => sum + length, 0) / 3
    : 1;
  const strength = (source.attractorStrength ?? 0) * scale;
  const { minSpeed = 0, maxSpeed = 0, minLifeTime = 0, maxLifeTime = 0 } = source;
  return {
    position: point(matrix, source.position ?? [0, 0, 0]),
    direction: direction(matrix, source.direction ?? [0, 1, 0]),
    rate: source.rate ?? 0,
    radius: (source.radius ?? 0) * scale,
    angles: [source.innerAngle ?? 0, source.angle ?? 0],
    speed: [minSpeed * scale, maxSpeed * scale],
    life: [minLifeTime, maxLifeTime],
    sizes: three(source.sizes, [0, 0, 0]).map((size) => size * scale),
    variance: source.sizeVariance ?? 0,
    colors: [0, 1, 2, 3].flatMap((n) => four(source[`color${n}`] ?? [0, 0, 0, 0])),
    midpoint: source.colorMidpoint ?? 0.5,
    tile: source.textureIndex ?? 0,
    drag: source.drag ?? 0,
    gravity: (source.gravity ?? 0) * scale,
    turbulence: (source.turbulenceAmplitude ?? 0) * scale,
    frequency: source.turbulenceFrequency ?? 1,
    spin: source.velocityStretchRotation ?? 0,
    // 跟着会动的部件走时，按走了多远冒
    ...(source.emissionDensity > 0 && {
      trail: {
        density: source.emissionDensity,
        densest: source.maxEmissionDensity ?? 10000,
        farthest: source.maxDisplacement ?? 1000,
        carry: source.inheritVelocity ?? 1,
      },
    }),
    ...(strength !== 0 && {
      attractor: { position: point(matrix, source.attractorPosition ?? [0, 0, 0]), strength },
    }),
  };
}

export const hiddenNode = (node) => node.display === false || node.display === 0;

/** 星门核心射出的光束：一组很小的粒子，写法都一样，运动可以直接写成公式。别的写法不认 */
function beamOf(node, matrix) {
  const [source] = node.particleEmitters ?? [];
  const effect = node.mesh?.transparentAreas?.[0]?.effect;
  const forces = node.mesh?.instanceGeometryResource?.forces ?? [];
  const drag = forces.find(({ _type }) => _type === 'EveParticleDragForce');
  const push = forces.find(({ _type }) => _type === 'Tr2ParticleDirectForce');
  const known =
    node.name === 'ParticleSystem_Forwards' &&
    source?._type === 'Tr2DynamicEmitter' &&
    shaderName(effect) === '2layermask' &&
    forces.length === 2 &&
    drag?.drag > 0 &&
    push;
  if (!known) return undefined;
  const generators = source.generators ?? [];
  const between = (generator, slot) => [
    generator?.minRange?.[slot] ?? 0,
    generator?.maxRange?.[slot] ?? 0,
  ];
  const ball = generators.find(({ _type }) => _type === 'Tr2SphereShapeAttributeGenerator');
  const values = parametersOf(effect);
  const maps = texturesIn(effect);
  const pair = (name, fallback) => four(values[name], fallback).slice(0, 2);
  const [level] = four(values.Color2, [1, 1, 1, 1]);
  return {
    matrix,
    rate: source.rate ?? 0,
    life: between(
      generators.find(({ elementType }) => elementType === 0),
      1,
    ),
    size: between(
      generators.find(({ customName }) => customName === 'size'),
      0,
    ),
    start: ball?.position?.[2] ?? 0,
    radius: ball?.maxRadius ?? 0,
    force: push.force?.[2] ?? 0,
    drag: drag.drag,
    color: three(values.SpriteColor, [1, 1, 1]).map((v) => v * level),
    stretch: four(values.VelocityStretch, [0, 0, 0, 0])[0],
    maps: [maps.TexMapLayer1, maps.TexMapLayer2, maps.MaskMap].map((map) => map ?? null),
    scales: [
      pair('Layer1TexCoordModifier', [1, 1, 0, 0]),
      pair('Layer2TexCoordModifier', [1, 1, 0, 0]),
    ],
    speeds: [pair('Layer1TexCoordSpeed', [0, 0, 0, 0]), pair('Layer2TexCoordSpeed', [0, 0, 0, 0])],
  };
}

/** 沿路线走的光点：空间站周围的小飞船，感染的船身上爬动的光。每个数的用途对着游戏截图和录像核对过 */
function trafficOf(mesh, effect, matrix) {
  const values = parametersOf(effect);
  const maps = texturesIn(effect);
  const [, , speed, spread] = four(values.TextureProperties, [0, 0, 0, 0]);
  return {
    matrix,
    routes: maps.PositionMap,
    spots: mesh.instanceGeometryResPath,
    mesh: mesh.instanceMeshIndex ?? 0,
    dot: maps.TexMap,
    tints: [three(values.GlowColor1), three(values.GlowColor2)],
    size: four(values.SpriteSizes, [0, 0, 0, 0])[0],
    speed,
    spread,
    // 推断：最小也有离镜头多远的这个比例大
    least: four(values.SpriteProperties, [0, 0, 0, 0])[1],
  };
}

/** 光斑的两种衰减：柔和的那种中间暗得多 */
const softness = (effect) => (shaderName(effect) === 'flarequadsoft' ? { soft: true } : {});

/** 活动特效里的实物，例如广告牌和小飞船：和船体一样的材质 */
const HULL_SHADERS = ['quadv5', 'quadenvironmentv5', 'quadheatv5'];

const emptyLists = () => ({
  lights: [],
  flares: [],
  meshes: [],
  emitters: [],
  beams: [],
  dust: [],
  traffic: [],
  clouds: [],
});
const LISTS = Object.keys(emptyLists());

/** 算节点自己的样子用不到的：下级另有一份，曲线和控制器只通过 `assign` 起作用 */
const APART = new Set(['objects', 'curveSets', 'controllers']);
/** 节点自己的样子由哪些对象决定 */
function partsIn(node) {
  const found = new Set([node]);
  const add = (value) => {
    if (!isObject(value) || found.has(value)) return;
    if (!Array.isArray(value)) found.add(value);
    for (const child of Object.values(value)) add(child);
  };
  for (const [key, value] of Object.entries(node)) if (!APART.has(key)) add(value);
  return found;
}
/** 算出来和上次一样的，接着用上次那份，下级就不用重算 */
const keep = (old, next) => (unchanged(old, next) ? old : next);
const keepFields = (old, next) => {
  const fields = Object.keys(next);
  const alike =
    old !== undefined &&
    Object.keys(old).length === fields.length &&
    fields.every((field) => unchanged(old[field], next[field]));
  return alike ? old : next;
};

/**
 * 走一遍树，收集这一刻的灯、光斑和面片。返回的函数每一刻调一次；没有改过的节点直接用上次的结果，
 * 所以收到的清单只能看，不能改。
 * @param state 航速、跃迁、停靠；中途要改的用 `assign` 改
 * @param event 是活动特效
 */
export function collector(tree, faction, locators, state, event) {
  const place = (node, parent) => {
    let moved = IDENTITY;
    let halo;
    let billboard = false;
    let bone;
    for (const modifier of node.transformModifiers ?? []) {
      if (modifier._type === 'EveChildModifierSRT') {
        moved = multiply(compose(modifier.translation, modifier.rotation, modifier.scaling), moved);
      } else if (/Halo/.test(modifier._type)) halo = true;
      // 没写编号的等于没有这一项，照旧跟上级的
      else if (/AttachToBone/.test(modifier._type)) bone = ownBone(modifier.boneIndex) ?? bone;
      else if (/CameraOrientedRotationConstrained/.test(modifier._type)) billboard = true;
    }
    const own =
      node.translation || node.rotation || node.scaling
        ? compose(node.translation, node.rotation, node.scaling)
        : (node.localTransform ?? IDENTITY);
    const matrix = multiply(multiply(moved, own), parent);
    return { matrix, halo: halo && direction(matrix, [0, 0, 1]), billboard, bone };
  };

  const addMesh = (node, { matrix, billboard }, own, { meshes, traffic }) => {
    const mesh = node.mesh;
    if (!mesh?.geometryResPath) return;
    for (const [kind, blend] of [
      ['additiveAreas', 'add'],
      ['transparentAreas', 'over'],
      ['opaqueAreas', 'solid'],
    ]) {
      for (const area of mesh[kind] ?? []) {
        const name = shaderName(area.effect);
        if (name === 'traffic') {
          traffic.push({ ...own, ...trafficOf(mesh, area.effect, matrix) });
          continue;
        }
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
        } else if (event && blend === 'solid' && HULL_SHADERS.includes(name)) {
          meshes.push({ ...at, kind: 'surface', opaque: true, ...glass(area.effect) });
        } else if (name === 'motionvectorramp') {
          meshes.push({ ...at, kind: 'flipbook', ...flipbook(area.effect) });
        } else if (name === 'childhazespherical') {
          meshes.push({ ...at, geometry: null, kind: 'haze', ...hazeOf(area.effect) });
        } else {
          const sheet = sheetReader(parametersOf(area.effect), texturesIn(area.effect))[name];
          if (sheet) meshes.push({ ...at, ...sheet() });
        }
      }
    }
  };

  // 藏着的也收进来，标上 shown: false：有的过一会儿才显示，每一刻的清单要对得上
  const read = (part, node, parent, halo, from) => {
    const out = emptyLists();
    part.out = out;
    if (node._type === 'EveChildSmartLightSet') {
      const shown = from.shown !== false && !hiddenNode(node);
      smartLights(node, parent, shown, faction, locators, state, out);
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
      shown: from.shown !== false && !hiddenNode(node),
    };
    if (node._type === 'EveChildQuad') {
      const size = axisLengths(at.matrix);
      out.flares.push({
        ...own,
        position: at.matrix.slice(12, 15),
        size: size.slice(0, 2),
        color: three(node.color, [1, 1, 1]).map((v) => v * (node.brightness ?? 1)),
        ...softness(node.effect),
        ...(facing && { facing, shrink: true }),
      });
    } else if (node._type === 'EveChildMesh') addMesh(node, at, own, out);
    else if (node._type === 'EveChildParticleSystem') {
      const beam = beamOf(node, at.matrix);
      if (beam) out.beams.push({ ...own, ...beam });
      else {
        // 连续触发的部件里，每放一次换一个 `_round`
        const dust = dustOf(node, at.matrix, (emitter) => emitterOf(emitter, at.matrix));
        if (dust) out.dust.push({ ...own, ...dust });
      }
      for (const source of node.particleEmitters ?? []) {
        // continuousEmitter 是 false 的不自己发，由别的粒子带着发：星门上有人跳跃时才有
        const steady = source.enabled !== false && source.continuousEmitter !== false;
        if (/^Tr2Gpu(Unique|Shared)Emitter$/.test(source._type) && steady) {
          out.emitters.push({ ...own, ...emitterOf(source, at.matrix) });
        }
      }
    }
    if (node._type === 'EveChildCloud2') {
      const cloud = cloudOf(node, at.matrix);
      if (cloud) out.clouds.push({ ...own, ...cloud });
    }
    for (const light of node.lights ?? []) {
      out.lights.push({ ...own, ...lightOf(light, at.matrix, faction) });
    }
    part.matrix = keep(part.matrix, at.matrix);
    part.facing = keep(part.facing, facing);
    part.own = keepFields(part.own, own);
  };

  /** 灯组的颜色还要看航速、停靠和跃迁 */
  const needs = (node) =>
    node._type === 'EveChildSmartLightSet' ? [...partsIn(node), state] : partsIn(node);
  const partOf = (node, above) =>
    watch(needs(node), { node, above, below: [], stale: true, changed: true });
  /** 这个节点和它下面的全部清单 */
  const walk = (part, parent, halo, from) => {
    const { node } = part;
    if (part.stale || part.parent !== parent || part.halo !== halo || part.from !== from) {
      read(part, node, parent, halo, from);
      Object.assign(part, { stale: false, parent, halo, from });
    } else if (!part.changed) return part.all;
    part.changed = false;
    part.all = part.out;
    if (node._type === 'EveChildSmartLightSet' || !node.objects?.length) return part.all;
    part.all = emptyLists();
    for (const list of LISTS) part.all[list].push(...part.out[list]);
    node.objects.forEach((child, n) => {
      if (!child) return;
      part.below[n] ??= partOf(child, part);
      const lists = walk(part.below[n], part.matrix, part.facing, part.own);
      for (const list of LISTS) for (const item of lists[list]) part.all[list].push(item);
    });
    return part.all;
  };
  const top = tree && partOf(tree);
  const nothing = {};
  return () => (top ? walk(top, IDENTITY, undefined, nothing) : emptyLists());
}

// ---- 探照灯组：灯的位置在船体配方里，样式在共用的特效里 ----

/** 随航速、停靠和跃迁变色；航速的算式给出混多少，停靠和跃迁可以在半路（0 到 1） */
function speedColor(color, modifiers, faction, { speed, warping, docked }) {
  let out = color;
  const run = (list, strength, called = false) => {
    for (const modifier of list ?? []) {
      if (!called && modifier.active === false && modifier._type.endsWith('Color')) continue;
      if (modifier._type === 'EveSmartLightAttributeModifierExpressionBucket') {
        const amount = evaluate(modifier.expression ?? '0', { shipSpeed: speed, shipMaxSpeed: 1 });
        run(modifier.attributeModifiers, strength * amount);
      } else if (modifier._type === 'EveSmartLightAttributeModifierControllerVariableListener') {
        const on = Number({ IsWarping: warping, isDocked: docked }[modifier.variableName] ?? 0);
        const share = modifier.invertReceivedValue ? 1 - on : on;
        if (share > 0) run(modifier.attributeModifiers, strength * share, on > 0);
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

function smartLights(set, parent, visible, faction, locators, state, out) {
  // 灯位有的写在自己这里，有的用船体的某一组
  const places = (set.distribution?.placementGenerators ?? []).flatMap((source) =>
    source._type === 'EveDistributionPlacementGeneratorLocators'
      ? (source.locators ?? [])
      : (locators.get((source.locatorSetName ?? 'damage').toLowerCase()) ?? []),
  );
  const add = (group, above, inherited) => {
    // 藏着的也收进来：两个时刻的清单要逐项对得上
    const shown = above && !hiddenNode(group);
    const own =
      inherited ??
      (group.useFactionColor
        ? colorOf(faction, group.factionColor)
        : three(group.customColor ?? group.color));
    const color = speedColor(own, group.attributeModifiers, faction, state);
    if (group.lightGroups) {
      for (const child of group.lightGroups) add(child, shown, color);
      return;
    }
    // 对着镜头才亮的光斑
    const facing = (group.attributeModifiers ?? []).some(
      (m) => m.useCameraPlacement && m.inversePlacementFormula,
    );
    for (const place of places) {
      const scale = place.scaling ?? [1, 1, 1];
      const bone = ownBone(place.boneIndex);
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
          shown,
          position: at,
          size: [size[0] * scale[0], size[1] * scale[1]],
          color: color.map((v) => v * level),
          ...softness(group.effect),
          ...(facing && { facing: ahead }),
        });
      } else if (/(Point|Spot)Light$/.test(group._type)) {
        out.lights.push({
          bone,
          shown,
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
            shown,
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
  for (const group of set.lightGroups ?? []) add(group, visible);
}

// ---- 汇总 ----

export const round = (value) =>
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
  if (Array.isArray(a)) {
    for (let i = 0; i < a.length; i++) if (!close(a[i], b[i])) return false;
    return true;
  }
  for (const key in a) if (!close(a[key], b[key])) return false;
  return true;
}

const samplesIn = (seconds) =>
  Math.min(MAX_SAMPLES, Math.max(8, Math.round(seconds * SAMPLE_RATE)));

/** 会循环变化的量另存一份：`{ 名称: { period, values } }` */
function withLoops(play, read) {
  play.seek();
  const first = read();
  // 下面要往里写，不能写进共用的那份
  const items = Object.fromEntries(
    Object.entries(first).map(([list, all]) => [list, all.map((item) => ({ ...item }))]),
  );
  for (const period of play.periods) {
    const count = samplesIn(period);
    const frames = Array.from({ length: count }, (_, i) => {
      play.seek((period * i) / count, period);
      return read();
    });
    for (const list of Object.keys(items)) {
      items[list].forEach((item, n) => {
        if (frames.every((frame) => frame[list][n] === frames[0][list][n])) return;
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

/** 颜色乘上引擎出力的几次方；和上次一样的接着用上次那份 */
export function colorScaled(item, power, old) {
  const color = item.color.map((v) => v * power ** item.thrust);
  return old && unchanged(old.color, color) ? old : { ...item, color };
}

/** 只遮光的黑烟。地图上太小看不出，不画；预览里照画 */
const sooty = (colors) => colors.every((v, i) => i % 4 === 3 || v < 0.02);
const dark = (color) => color.every((v) => Math.abs(v) < 1e-4);
/** 黑的也看得见：挡住后面的，或者只有外圈亮 */
const blocks = (item) =>
  item.kind === 'flat' &&
  ((item.blend !== 'add' && item.cover > 0) || Boolean(item.outer && !dark(item.outer)));
export const unseen = (item) =>
  (item.shown === false && !item.loops?.shown?.values.some(Boolean)) ||
  (!item.loops &&
    ((item.color && dark(item.color) && !blocks(item)) ||
      // 发射器的半径是 0 表示从一个点冒出来，不是看不见
      (item.radius === 0 && item.rate === undefined) ||
      (item.fresnel?.[1] === 0 && !item.floor && !item.fresnel[2]))) ||
  (item.rate === 0 && !item.loops?.rate) ||
  (item.size === 0 && !item.loops?.size) ||
  (item.colors && !item.loops?.colors && sooty(item.colors));

/** 建筑的节日烟花，见 events.mjs */
export const FESTIVE = /(_winterfirework_loader_01a|\/valentines_structure_fireworks_01)\.red$/i;

/**
 * 船体带的特效：文件和摆在哪里。同一个文件可以摆几份。配方写的是 .red，客户端里是 .black。
 * 早期的船体（没标 `sof6`）列在 `children` 里，按分组编号由势力配方决定显示不显示：势力写了这一组的，
 * 只有明写显示的才显示，写了几条的看最后一条；没写的照常显示。节日烟花平时全是藏着的，由活动开关决定。
 */
export function effectPlaces(hull, faction, groups) {
  const visible = new Map(
    (faction.children ?? [])
      .filter(({ groupIndex = -1 }) => groupIndex !== -1)
      .map(({ groupIndex, isVisible }) => [groupIndex, isVisible === true]),
  );
  const items = hull.sof6
    ? (hull.childSets ?? [])
        .filter((set) => groups.has(set.visibilityGroup ?? 'primary'))
        .flatMap((set) => set.items ?? [])
    : (hull.children ?? []).filter(
        ({ groupIndex = -1, redFilePath }) =>
          FESTIVE.test(redFilePath ?? '') || (visible.get(groupIndex) ?? true),
      );
  return items
    .filter(({ redFilePath }) => redFilePath)
    .map(({ redFilePath, translation, rotation, scaling }) => ({
      path: redFilePath.replace(/\.red$/i, '.black'),
      translation,
      rotation,
      scaling,
    }));
}

/** 船体配方里的灯位：组名和具体名称都不分大小写 */
export const locatorsOf = (hull) =>
  new Map(
    (hull.locatorSets ?? [])
      .flatMap((set) => [set, ...(set.locatorSets ?? [])])
      .map((set) => [set.name?.toLowerCase(), set.locators ?? []]),
  );

/** 光斑的边长超过船体半径的这么多倍时，画在船体后面，不然整艘船像蒙了一层雾 */
export const WIDE = 4;

/** 有没有能启动、关闭的星门曲线 */
export function hasGate(node, seen = new Set()) {
  if (!isObject(node) || seen.has(node)) return false;
  seen.add(node);
  if (node._type === 'TriCurveSet' && node.name === GATE_CURVES) return true;
  return Object.values(node).some((child) => hasGate(child, seen));
}

/**
 * 停着时的样子，系内地图打包模型时用；预览里实时运行，见 live.mjs。
 * 给一点点航速，否则警灯这类按航速调快慢的会停在半亮。
 * @param placed 解码后的特效（`tree`），和各自摆在船体的哪里
 * @param variables 打开的活动给控制器的值（见 events.mjs）
 */
export function effectsOf(placed, hull, faction, groups, variables = {}) {
  /** 断开的星门一直是熄灭的 */
  const disconnected = variables.InvasionState > 0;
  const locators = locatorsOf(hull);
  const size = hull.boundingSphere?.[3] ?? 0;
  const stage = {
    docked: false,
    warping: false,
    size,
    variables,
    range: 'NormalLoop',
    gateOff: disconnected,
    speed: 0.01,
  };
  // 那一点点航速只给控制器，灯组按停着的算
  const resting = { ...stage, speed: 0 };
  const all = {
    ...glowsOf(hull, faction, groups, 0.3),
    emitters: [],
    beams: [],
    traffic: [],
  };
  for (const source of placed) {
    const play = player(source, faction, stage);
    const lists = withLoops(play, collector(play.tree, faction, locators, resting, play.event));
    // 地图上不做老式粒子
    for (const list of Object.keys(all)) all[list].push(...lists[list]);
  }
  if (disconnected) all.beams = [];
  return Object.fromEntries(
    Object.entries(all).map(([list, items]) => [
      list,
      items
        .filter((item) => !unseen(item))
        .map((item) =>
          list === 'flares' && size > 0 && Math.min(...item.size) > WIDE * size
            ? { ...item, behind: true }
            : item,
        )
        .map(({ shown, ...item }) => round(item.loops?.shown ? { ...item, shown } : item)),
    ]),
  );
}

/** 信息窗口刚打开时的灯光：一圈灯边转边亮起来 */
export const INTRO_FILE = 'res:/dx9/scene/showinfo/showinfowindow_lightrig_01a.black';

/** 每秒采样 `rate` 次：`light` 是亮度（0 到 1），`turn` 是离最后停下的位置 `last` 还差的角度（弧度） */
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
    last: round(last),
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
