/**
 * 让特效实时跑起来：状态机、曲线组照 CCP 公开的 carbonengine/trinity（MIT）的 Tr2StateMachine 和
 * TriCurveSet，每一刻给出和 effects.mjs 一样的清单。纯函数，不碰界面和 three.js。
 */
import { evaluate, hashed } from './expression.mjs';
import {
  assign,
  collector,
  colorScaled,
  curveEnd,
  curveValue,
  curvesIn,
  hiddenNode,
  hullRange,
  keyed,
  link,
  runSet,
  settle,
  targetOf,
} from './effects.mjs';
import { fractalAt } from './noise.mjs';

/** 一次最多连走几步，防止文件里写了死循环 */
const MOST_HOPS = 20;
/** 灯组换颜色用几秒，和客户端的 crossFadeDuration 一样 */
const FADE = 2.5;
/** 刚打开时先悄悄走这么多秒，直接看到稳定的样子 */
const SETTLE = 12;
/** 悄悄走的时候一步多长；平时照游戏每秒 60 步，有的计数器按步数加 */
const COARSE = 0.1;
const FINE = 1 / 60;
/** 两次画面之间最多算这么久；切走标签页再回来时不会一下子跳很远 */
const LONGEST = 0.1;
/** 停着也给控制器一点点航速，和客户端里一样不会正好是 0，否则有的灯停在半亮 */
const DRIFT = 0.01;

/** 各文件记“现在几杀”和“放到第几杀”的变量名 */
const KILL_NOW = /^_?killCount$/i;
const KILL_PLAYED = /^(killCountCached|cachedKillCount|_last(On)?KillCount)$/i;
/** 条件里拿现在几杀和一个档比的地方，例如 `KillCount >= Stage1UpTo` */
const KILL_STEP = /(?<!\w)_?killCount\s*(?:\(\s*\))?\s*(<=|>=|==|<|>)\s*(\w+)/gi;

const isObject = (value) => value !== null && typeof value === 'object';

/** 一组曲线播到哪了：TriCurveSet */
class Track {
  constructor(set) {
    this.set = set;
    this.time = 0;
    this.playing = set.playOnLoad !== false;
    this.range = undefined;
  }

  /** `name` 是空的播整组；没有这一段的不动 */
  play(name) {
    const range = name && this.set.ranges?.find((entry) => entry.name === name);
    if (name && !range) return;
    if (range) {
      const [a, b] = [range.startTime ?? 0, range.endTime ?? 0];
      this.range = { from: Math.min(a, b), to: Math.max(a, b), looped: range.looped === true };
    } else this.range = undefined;
    this.playing = true;
    this.time = 0;
  }

  advance(seconds, faction) {
    if (!this.playing) return;
    this.time += seconds * (this.set.scale ?? 1);
    const { range } = this;
    if (range) {
      const { from, to, looped } = range;
      this.time = Math.max(this.time, from);
      if (this.time > to) {
        this.time = looped && to > from ? from + ((this.time - from) % (to - from)) : to;
      }
    }
    runSet(this.set, this.time, faction);
  }

  /** 控制器直接指定走到哪 */
  seek(time, faction) {
    this.time = time;
    runSet(this.set, time, faction);
  }

  /** 这一段、或者整组有多长 */
  length(name) {
    if (!name) return Math.max(0, ...[...curvesIn(this.set)].flatMap(keyed).map(curveEnd));
    const range = this.set.ranges?.find((entry) => entry.name === name);
    return range ? (range.endTime ?? 0) - (range.startTime ?? 0) : 0;
  }
}

/** 节点下面的全部曲线组；控制器只管自己这个节点和下级的 */
function setsUnder(node, tracks, found = []) {
  for (const set of node.curveSets ?? []) if (tracks.has(set)) found.push(tracks.get(set));
  for (const child of node.objects ?? []) if (child) setsUnder(child, tracks, found);
  return found;
}

/** 一台状态机 */
class Machine {
  constructor(machine, world) {
    this.states = machine.states ?? [];
    this.start = machine.startState ?? this.states[0];
    this.world = world;
    this.since = 0;
    this.state = undefined;
    /** 正在播、换状态前要等它播完一轮的段 */
    this.waits = [];
  }

  begin() {
    this.enter(this.start);
    this.follow();
  }

  enter(state) {
    const { world } = this;
    this.state = state;
    this.waits = [];
    this.driven = [];
    for (const action of state?.actions ?? []) {
      switch (action._type) {
        case 'Tr2ActionPlayCurveSet': {
          const played = world.tracks.filter(({ set }) => set.name === action.curveSetName);
          for (const track of played) track.play(action.rangeName);
          if (!action.syncToRange || !action.rangeName) break;
          const length = Math.max(0, ...played.map((track) => track.length(action.rangeName)));
          if (length > 0)
            this.waits.push({ length, since: world.clock.now, last: world.clock.now });
          break;
        }
        case 'Tr2ActionSetValue': {
          const target = world.target(action);
          assign(target, action.attribute, evaluate(action.value ?? '0', world.terms));
          break;
        }
        case 'Tr2ActionAnimateCurveSet': {
          const track = action.curveSet && world.all.get(action.curveSet);
          if (track) this.driven.push({ track, expression: action.value ?? 'StateTime()' });
          break;
        }
        case 'Tr2ActionAnimateValue':
          this.driven.push({
            target: world.target(action),
            attribute: action.attribute,
            expression: action.value ?? 'Curve(StateTime())',
            curve: action.curve,
          });
          break;
        default:
      }
    }
    this.since = world.clock.now;
  }

  leave() {
    for (const action of this.state?.actions ?? []) {
      if (action._type !== 'Tr2ActionPlayCurveSet') continue;
      for (const track of this.world.tracks) {
        if (track.set.name === action.curveSetName) track.playing = false;
      }
    }
  }

  /** 条件已经满足的第一条转换 */
  way() {
    const { world } = this;
    world.clock.state = this.since;
    return (this.state?.transitions ?? []).find(
      ({ condition = '', name }) =>
        this.states.some((state) => state.name === name) &&
        (condition.trim() === '' || evaluate(condition, world.terms) !== 0),
    );
  }

  /** 可以走的下一个状态 */
  next() {
    const { world } = this;
    const way = this.way();
    if (!way) return undefined;
    const { now } = world.clock;
    const held = this.waits.some(
      ({ length, since, last }) =>
        now !== since && Math.trunc((now - since) / length) === Math.trunc((last - since) / length),
    );
    return held ? undefined : this.states.find((state) => state.name === way.name);
  }

  follow() {
    for (let hop = 0, to = this.next(); to && hop < MOST_HOPS; hop++, to = this.next()) {
      this.leave();
      this.enter(to);
    }
  }

  /** 换完状态以后，由算式带着走的 */
  drive(faction) {
    const { world } = this;
    world.clock.state = this.since;
    for (const wait of this.waits) wait.last = world.clock.now;
    for (const { track, target, attribute, expression, curve } of this.driven) {
      world.curve = curve;
      const value = evaluate(expression, world.terms);
      if (track) track.seek(value, faction);
      else assign(target, attribute, value);
    }
  }
}

/** 曲线里的随机抖动，每条曲线不一样；引擎的 `TriPerlinCurve` 没有算式，直接给一个取值的函数 */
function shake(curve, n) {
  const start = (n * 0.618) % 1;
  curve.noise = (x) => fractalAt(x + start, 1, 1, 1);
  curve.fractal = (x, alpha, beta, layers) => fractalAt(x + start, alpha, beta, layers);
}

/** 服务器时间的年、月、日、时、分、秒，UTC */
const dateParts = () => {
  const now = new Date();
  return [
    now.getUTCFullYear(),
    now.getUTCMonth() + 1,
    now.getUTCDate(),
    now.getUTCHours(),
    now.getUTCMinutes(),
    now.getUTCSeconds(),
  ];
};
/** 从年比到秒，-1 是不限；第一个不相等的说了算，全相等算成立 */
const compared =
  (wins) =>
  (...wanted) => {
    const parts = dateParts();
    const at = parts.findIndex((part, i) => (wanted[i] ?? -1) !== -1 && part !== wanted[i]);
    return Number(at < 0 || wins(parts[at], wanted[at]));
  };
const serverTime = {
  ServerYear: () => dateParts()[0],
  ServerMonth: () => dateParts()[1],
  ServerDay: () => dateParts()[2],
  ServerHour: () => dateParts()[3],
  ServerMinute: () => dateParts()[4],
  ServerSecond: () => dateParts()[5],
  /** 0 是星期天 */
  ServerDayOfWeek: () => new Date().getUTCDay(),
  IsWeekend: () => Number([0, 6].includes(new Date().getUTCDay())),
  /** 走到这个周期的第几秒 */
  ServerTimePhase: (period) => (period ? (Date.now() / 1000) % Math.abs(period) : 0),
  ServerTimeGreaterThan: compared((now, limit) => now > limit),
  ServerTimeLessThanOrEqual: compared((now, limit) => now < limit),
  ServerTimeEqual: compared(() => false),
};

/** 有没有哪段文字提到它；树里会互相引用，每个对象只看一次 */
function mentions(value, pattern, seen = new Set()) {
  if (typeof value === 'string') return pattern.test(value);
  if (!isObject(value) || seen.has(value)) return false;
  seen.add(value);
  return Object.values(value).some((child) => mentions(child, pattern, seen));
}

/** 一个特效文件 */
class Effect {
  /** @param seed 0 到 1，决定控制器里每次抽到什么 */
  constructor(source, faction, inputs, stage, seed) {
    const { tree, curveSets, controllers } = link(source.tree);
    settle(tree, source);
    this.source = source;
    this.faction = faction;
    this.clock = { now: 0, state: 0 };
    let drawn = 0;
    this.random = () => hashed(seed * 1000 + drawn++);
    this.tracks = new Map([...curveSets].map((set) => [set, new Track(set)]));
    /** 由控制器播放的；其余的从打开起一直在播 */
    this.led = new Set(
      controllers.flatMap(({ controller }) =>
        (controller.stateMachines ?? []).flatMap((machine) =>
          (machine.states ?? []).flatMap((state) =>
            (state.actions ?? []).map((action) => action.curveSetName ?? action.curveSet?.name),
          ),
        ),
      ),
    );
    this.attributes = [];
    const seen = new Set();
    const visit = (node) => {
      if (!isObject(node) || seen.has(node)) return;
      seen.add(node);
      if (/^Eve(Camera|SpaceObject)FxAttributes$/.test(node._type)) this.attributes.push(node);
      if (/Expression$|^TriPerlinCurve$/.test(node._type ?? '')) shake(node, seen.size);
      for (const child of Object.values(node)) visit(child);
    };
    visit(tree);
    this.collect = collector(tree, faction, inputs.locators, inputs.lamps, source.event);
    this.look(inputs);
    this.variables = controllers.flatMap(({ controller }) => controller.variables ?? []);
    this.machines = controllers.flatMap(({ controller, owner }) => {
      const world = this.worldOf(controller, owner, inputs);
      return (controller.stateMachines ?? []).map((machine) => new Machine(machine, world));
    });
    this.set(inputs);
    // 载入时直接落在现在的数字。有的文件自己不写，会从 0 开始把已有的击杀一个个补放
    for (const node of this.variables) {
      if (KILL_NOW.test(node.name) || KILL_PLAYED.test(node.name)) {
        assign(node, 'value', inputs.attributes.killCount);
      }
    }
    this.hull(stage);
    for (const machine of this.machines) machine.begin();
  }

  worldOf(controller, owner, inputs) {
    const { clock } = this;
    const tracks = setsUnder(owner, this.tracks);
    const variables = new Map((controller.variables ?? []).map((node) => [node.name, node]));
    for (const node of variables.values()) node.value = node.defaultValue ?? 0;
    const length = (name) => {
      const cut = String(name).indexOf('/');
      const [set, range] = cut < 0 ? [name, ''] : [name.slice(0, cut), name.slice(cut + 1)];
      const named = tracks.filter((track) => track.set.name === set);
      return Math.max(0, ...named.map((track) => track.length(range)));
    };
    const world = {
      tracks,
      all: this.tracks,
      clock,
      curve: undefined,
      target: ({ path, destination }) =>
        path ? (variables.get(path) ?? targetOf(owner, path)) : destination,
      terms: {
        ...serverTime,
        StateTime: () => clock.now - clock.state,
        CurveSetTime: length,
        AnimationTime: () => 0,
        IsAnimationPlaying: () => 0,
        Curve: (time) => (world.curve && curveValue(world.curve, time, this.faction)) ?? 0,
        Random: (low, high) => low + Math.floor(this.random() * Math.trunc(high - low)),
        ShaderQuality: () => 2,
        KillCount: () => inputs.attributes.killCount,
        ShipSpeed: () => inputs.speed,
        ShipMaxSpeed: () => 1,
        ShipBoosterIntensity: () => inputs.speed,
        BoundingSphereRadius: () => inputs.size,
      },
    };
    // 文件自己没列的变量，直接读游戏给的
    for (const name of Object.keys(inputs.variables)) {
      if (!variables.has(name)) {
        Object.defineProperty(world.terms, name, { get: () => inputs.variables[name] });
      }
    }
    for (const [name, node] of variables) {
      Object.defineProperty(world.terms, name, { get: () => node.value });
    }
    return world;
  }

  /** 游戏给控制器的变量 */
  set(inputs) {
    for (const node of this.variables) {
      const value = inputs.variables[node.name];
      if (value !== undefined) assign(node, 'value', value);
    }
  }

  /** 镜头、击杀数这类可以给曲线当来源的 */
  look(inputs) {
    for (const node of this.attributes) {
      for (const [name, value] of Object.entries(inputs.attributes)) assign(node, name, value);
    }
  }

  /** 船体自己的控制器按名字播的那些 */
  hull(stage) {
    const active = [...this.tracks.keys()].some(({ name }) => name === 'ActiveLoop');
    for (const track of this.tracks.values()) {
      const played = hullRange(track.set, stage, active);
      if (played) track.play(played.range?.name ?? '');
      else if (track.hulled) track.playing = false;
      track.hulled = Boolean(played);
    }
  }

  step(seconds, inputs) {
    this.clock.now += seconds;
    this.look(inputs);
    this.set(inputs);
    for (const machine of this.machines) machine.follow();
    for (const machine of this.machines) machine.drive(this.faction);
    for (const track of this.tracks.values()) track.advance(seconds, this.faction);
  }

  /** 换成重新开始的一份时，一直在播的那些接着原来的地方，灯不会跳 */
  resume(old) {
    const before = [...old.tracks.values()];
    [...this.tracks.values()].forEach((track, i) => {
      if (!this.led.has(track.set.name) && !track.hulled) track.time = before[i].time;
    });
  }

  /** 击杀数悄悄换成 `count`：没放完的接着放，差几个还是差几个；变少时排着的也不放了 */
  recount(count, change) {
    for (const node of this.variables) {
      if (KILL_NOW.test(node.name)) assign(node, 'value', count);
      else if (KILL_PLAYED.test(node.name)) {
        assign(node, 'value', change > 0 ? node.value + change : count);
      }
    }
  }
}

/** 击杀数到这些数字会换样子 */
function killSteps(tree) {
  const steps = new Set();
  for (const { controller } of link(tree).controllers) {
    const variables = new Map((controller.variables ?? []).map((node) => [node.name, node]));
    for (const { condition } of (controller.stateMachines ?? []).flatMap((machine) =>
      (machine.states ?? []).flatMap((state) => state.transitions ?? []),
    )) {
      for (const [, sign, name] of (condition ?? '').matchAll(KILL_STEP)) {
        if (KILL_PLAYED.test(name)) continue;
        const step = variables.has(name) ? (variables.get(name).defaultValue ?? 0) : Number(name);
        if (Number.isFinite(step)) steps.add(sign === '>' || sign === '<=' ? step + 1 : step);
      }
    }
  }
  return [...steps];
}

/** 去掉永远看不见的节点（藏着，也没有曲线或控制器会改它），免得白下载。空位留着，控制器按第几个找下级 */
export function pruned(tree) {
  const { tree: root, curveSets, controllers } = link(tree);
  const written = new Set();
  for (const set of curveSets) {
    for (const { destinationObject } of set.bindings ?? []) written.add(destinationObject);
  }
  for (const { controller, owner } of controllers) {
    for (const machine of controller.stateMachines ?? []) {
      for (const { path, destination } of (machine.states ?? []).flatMap((s) => s.actions ?? [])) {
        written.add(path ? targetOf(owner, path) : destination);
      }
    }
  }
  const hidden = (node) => hiddenNode(node) && !written.has(node);
  const seen = new Set();
  const visit = (node) => {
    if (!isObject(node) || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node.objects)) {
      node.objects = node.objects.map((child) => (child && hidden(child) ? null : child));
      node.objects.forEach(visit);
    }
  };
  visit(root);
  return root;
}

const LISTS = ['lights', 'flares', 'meshes', 'emitters', 'beams', 'traffic'];

/**
 * 让一件模型的特效动起来。清单的项数和顺序从头到尾不变，没变的项是同一个对象。
 * @param sources 每个文件的特效树和摆在哪里；`skip` 是文件不全、不画的那几项
 */
export function createLive({ sources, size, locators, faction, variables, glows, disconnected }) {
  const inputs = {
    speed: DRIFT,
    size,
    locators,
    lamps: { speed: DRIFT, warping: 0, docked: 0 },
    variables: { ActivationStrength: 1, isDocked: 0, IsWarping: 0, ...variables },
    attributes: {
      killCount: 0,
      activationStrength: 1,
      activeTurretCount: 0,
      distanceToCamera: size * 4,
      cameraRotation: [0, 0, 1],
      boundingSphereRadius: size,
    },
  };
  const wanted = { speed: 0, docked: false, warping: false };
  let stage = { range: 'NormalLoop', gateOff: disconnected };
  let ready = false;
  /** 打开以后放过击杀特效 */
  let fired = false;
  /** 每个文件一个种子，重新开始时随机的样子不变 */
  const seeds = sources.map(() => Math.random());
  const make = (i) => new Effect(sources[i], faction, inputs, stage, seeds[i]);
  const effects = sources.map((_, i) => make(i));
  const killFiles = sources.map(({ tree }) => mentions(tree, /killCount/i));
  const steps = sources.map(({ tree }, i) => (killFiles[i] ? killSteps(tree) : []));

  /** 灯组的颜色慢慢换；停靠、跃迁的变量当场就换 */
  const take = (seconds) => {
    const { lamps } = inputs;
    inputs.speed = wanted.warping ? 1 : Math.min(1, Math.max(DRIFT, wanted.speed));
    inputs.variables.isDocked = Number(wanted.docked);
    inputs.variables.IsWarping = Number(wanted.warping);
    assign(lamps, 'speed', inputs.speed);
    for (const name of ['docked', 'warping']) {
      const part = seconds / FADE;
      const to = Number(wanted[name]);
      assign(lamps, name, Math.min(Math.max(to, lamps[name] - part), lamps[name] + part));
    }
  };
  const run = (list, seconds, longest = COARSE) => {
    const count = Math.max(1, Math.round(seconds / longest));
    const step = seconds / count;
    for (let i = 0; i < count; i++) {
      take(step);
      for (const effect of list) effect.step(step, inputs);
    }
  };
  /** 击杀数定了才能启动，不然会把已有的当成刚打的 */
  const open = () => {
    ready = true;
    for (const i of effects.keys()) if (killFiles[i]) effects[i] = make(i);
    rest(effects);
  };
  /** 悄悄走到稳定的样子。先当作在太空里停着，再换成要的样子，灯才会照文件写的顺序打开 */
  const rest = (list) => {
    const goal = { ...wanted };
    Object.assign(wanted, { docked: false, warping: false });
    run(list, SETTLE);
    Object.assign(wanted, goal);
    if (goal.docked || goal.warping) run(list, SETTLE);
  };
  /** 这几个文件重新开始，直接落在现在的档；一直亮着的灯接着原来的地方 */
  const restart = (again) => {
    const old = again.map((i) => effects[i]);
    for (const i of again) effects[i] = make(i);
    rest(again.map((i) => effects[i]));
    again.forEach((i, n) => effects[i].resume(old[n]));
  };
  /** 不放特效，换成这个数字：还在同一档的画面不动，换了档的才重新开始 */
  const land = (count) => {
    const { killCount } = inputs.attributes;
    const [low, high] = [Math.min(count, killCount), Math.max(count, killCount)];
    if (low === high) return;
    inputs.attributes.killCount = count;
    const files = [...effects.keys()].filter((i) => killFiles[i]);
    const moved = files.filter((i) => steps[i].some((step) => low < step && step <= high));
    for (const i of files) if (!moved.includes(i)) effects[i].recount(count, count - killCount);
    if (moved.length > 0) restart(moved);
  };

  const thrust = () => 0.3 * (1 - inputs.lamps.docked) + 0.7 * (inputs.speed - DRIFT);
  let power;
  let hullGlows = glows;
  /** 船体配方里跟着引擎亮的那些 */
  const glowing = () => {
    const now = Number(thrust().toFixed(3));
    if (now === power) return hullGlows;
    power = now;
    hullGlows = Object.fromEntries(
      Object.entries(glows).map(([list, items]) => [
        list,
        items.map((item, i) => (item.thrust ? colorScaled(item, now, hullGlows[list][i]) : item)),
      ]),
    );
    return hullGlows;
  };

  return {
    /** 认不认停靠；引擎以外还有没有东西会变 */
    docks:
      sources.some(({ tree }) => mentions(tree, /^isDocked$/)) ||
      Object.values(glows).some((items) => items.some((item) => item.thrust)),
    /** 有没有状态机要看击杀数 */
    kills: killFiles.includes(true),
    /** @param to 航速占最大航速的比例，停靠和跃迁 */
    fly(to) {
      Object.assign(wanted, to);
    },
    /** 船体动画换段、星门开关时调用 */
    stage(range, gateOff = false) {
      const next = { range, gateOff: gateOff || disconnected };
      if (next.range === stage.range && next.gateOff === stage.gateOff) return;
      stage = next;
      for (const effect of effects) effect.hull(stage);
    },
    /** 镜头朝后的方向，和离船多远 */
    look(cameraRotation, distanceToCamera) {
      Object.assign(inputs.attributes, { cameraRotation, distanceToCamera });
    },
    /** @param quiet 不放特效，直接落到这个数字 */
    kill(count, quiet = false) {
      if (!ready) inputs.attributes.killCount = count;
      else if (quiet || count <= inputs.attributes.killCount) land(count);
      else {
        // 连着加的，文件自己会排队；一次多了几个的只放最后一个
        land(count - 1);
        inputs.attributes.killCount = count;
        fired = true;
      }
    },
    /** 往前走这么多秒；第一次先走到稳定的样子 */
    step(seconds) {
      if (!ready) {
        open();
        return;
      }
      const passed = Math.min(LONGEST, seconds);
      if (!(passed > 0)) return;
      run(effects, passed, FINE);
    },
    /** 不看过程，直接到稳定的样子：减少动态效果时用 */
    rest() {
      if (!ready) {
        open();
        return;
      }
      if (fired) restart([...effects.keys()].filter((i) => killFiles[i]));
      fired = false;
      run(effects, SETTLE);
    },
    read() {
      const all = Object.fromEntries(LISTS.map((list) => [list, [...(glowing()[list] ?? [])]]));
      effects.forEach((effect, i) => {
        const lists = effect.collect();
        const { skip } = sources[i];
        for (const list of LISTS) {
          const gone = skip?.[list];
          // 没启动、断开的星门没有光束
          const dark = list === 'beams' && stage.gateOff;
          lists[list].forEach((item, n) => {
            if (!gone?.includes(n)) all[list].push(dark ? { ...item, shown: false } : item);
          });
        }
      });
      return all;
    },
    /** 现在各在哪个状态，测试和查错用 */
    get states() {
      return effects.map(({ machines }) => machines.map(({ state }) => state?.name));
    },
  };
}
