/**
 * 进出星系的过渡。星图和星系里面是叠着的两层画布：这里决定哪一层看得见、哪一层在重画，
 * 播放中间的动画，也管到头后的提示和提前加载。从一个星系到另一个星系由系内地图自己移过去，这里只等它。状态（在哪个星系里面）由 MapView 决定，先变，画面跟上。
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, type Ref } from 'vue';
import type { StarMap } from './starMap';
import type { SystemMap } from './systemMap';

export type Layer = 'star' | 'local';

/** 星图放大到几倍时正好完全消失 */
const ZOOM = 6;
const EXPAND_MS = 500;
const FADE_MS = 250;
const SWITCH_OUT_MS = 120;
const SWITCH_IN_MS = 250;
/** 最多等多久再动：实体的第一批，或者星图建好 */
const WAIT_MS = 400;
/** 滚轮停多久才算另一次 */
const PAUSE_MS = 200;
const DWELL_MS = 300;
const HINT_MS = 3000;

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function useCrossing(options: {
  /** 一开始在哪一层 */
  first: Layer;
  star: {
    box: Readonly<Ref<HTMLElement | undefined>>;
    map: () => StarMap | undefined;
    /** 没建的建好，换了 2D、3D 的按新的摆好 */
    open: () => Promise<StarMap | undefined>;
  };
  local: {
    box: Readonly<Ref<HTMLElement | undefined>>;
    open: () => SystemMap | undefined;
    map: () => SystemMap | undefined;
    /** 开始取现在这个星系的实体；第一批到了或者取不到时完成 */
    load: (direct: boolean) => Promise<void>;
    /** 图上先留着原来的实体 */
    keep: (on: boolean) => void;
    /** 过渡完了 */
    settle: () => void;
    preload: (system: number) => void;
  };
  /** 到头后继续缩放：进画面中间的星系，或者出来 */
  cross: (system?: number) => void;
}) {
  const { star, local } = options;
  const layer = ref<Layer>(options.first);
  const busy = ref(false);
  /** 正从一个星系移到另一个：画面还能操作，再去别处时从现在的画面接着走 */
  const travelling = ref(false);
  const shows = reactive({ star: options.first === 'star', local: options.first === 'local' });
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  let ticket = 0;
  let finish: (() => void) | undefined;
  let focused = false;

  const style = (box: HTMLElement | undefined, opacity?: number, scale?: number) => {
    if (!box) return;
    box.style.opacity = opacity === undefined ? '' : String(opacity);
    box.style.transform = scale === undefined ? '' : `scale(${scale})`;
  };

  /** 停在一层：另一层不再重画 */
  const settle = (next: Layer) => {
    style(star.box.value);
    style(local.box.value);
    layer.value = next;
    shows.star = next === 'star';
    shows.local = next === 'local';
    if (next === 'star') {
      local.map()?.pause();
      star.map()?.resume();
    } else {
      star.map()?.pause();
      const map = local.open();
      map?.endCross();
      local.keep(false);
      local.settle();
    }
    // 移过来的时候滚轮已经能接手，不用再等它停
    quiet = travelling.value;
    busy.value = travelling.value = false;
    if (!focused) return;
    focused = false;
    const box = (next === 'star' ? star : local).box.value;
    // 等 inert 去掉以后才能获得焦点
    requestAnimationFrame(() => box?.focus({ preventScroll: true }));
  };

  /** 播一段；中途又要去别处时不再继续 */
  const play = (ms: number, alive: () => boolean, frame: (t: number) => void) =>
    new Promise<void>((done) => {
      const start = performance.now();
      const step = () => {
        if (!alive()) return done();
        const t = clamp((performance.now() - start) / ms);
        frame(t);
        if (t < 1) requestAnimationFrame(step);
        else done();
      };
      step();
    });

  /** e：0 是星图，1 是星系里面 */
  const expand = (e: number) => {
    style(star.box.value, 1 - clamp((e - 0.1) / 0.35), ZOOM ** e);
    local.map()?.drawCross(e);
  };

  const goIn = async (system: number, first: Promise<void>, alive: () => boolean) => {
    const map = star.map();
    const ms = map?.approach(system);
    await Promise.all([Promise.race([first, sleep(WAIT_MS)]), ms ? sleep(ms) : undefined]);
    if (!alive()) return;
    const inner = local.open();
    map?.hold();
    if (ms === undefined || !inner) {
      style(local.box.value, 0);
      shows.local = true;
      return play(FADE_MS, alive, (t) => style(local.box.value, ease(t)));
    }
    inner.enter(map?.angle);
    shows.local = true;
    await play(EXPAND_MS, alive, (t) => expand(ease(t)));
  };

  const goOut = async (
    system: number,
    still: boolean,
    /** 还没到就要出去：画面停在这一刻淡出 */
    halfway: boolean,
    alive: () => boolean,
  ) => {
    if (halfway) local.map()?.halt();
    const map = await Promise.race([star.open(), sleep(WAIT_MS)]);
    if (!alive()) return;
    if (!map) return;
    const inner = local.map();
    map.resume();
    const placed = map.place(system, inner?.angle);
    if (still) return;
    map.hold();
    shows.star = true;
    if (!placed || !inner || halfway) {
      return play(FADE_MS, alive, (t) => style(local.box.value, 1 - ease(t)));
    }
    inner.exit();
    await play(EXPAND_MS, alive, (t) => expand(ease(1 - t)));
  };

  const goAcross = async (next: number, first: Promise<void>, alive: () => boolean) => {
    const box = local.box.value;
    const inner = local.map();
    const moving = inner?.travel(next, first, () => alive() && local.keep(false));
    if (moving) {
      travelling.value = true;
      return moving;
    }
    // 有一头没有真实的位置，或者要减少动态效果：淡出再淡入
    inner?.halt();
    await play(SWITCH_OUT_MS, alive, (t) => style(box, 1 - t));
    if (!alive()) return;
    local.keep(false);
    await Promise.race([first, sleep(WAIT_MS)]);
    if (!alive()) return;
    inner?.approach(SWITCH_IN_MS, 3);
    await play(SWITCH_IN_MS, alive, (t) => style(box, ease(t)));
  };

  /** 画面跟到新的地方；播完返回 true，中途又去了别处返回 false */
  const go = async (next: number | undefined, before: number | undefined): Promise<boolean> => {
    const { value: onTheWay } = travelling;
    // 移动途中又去别处：从现在的画面接着走
    if (onTheWay) finish = undefined;
    else finish?.();
    travelling.value = false;
    const mine = ++ticket;
    const alive = () => mine === ticket;
    const from = (layer.value === 'star' ? star : local).box.value;
    focused ||= !!from && from.contains(document.activeElement);
    edge.value = undefined;
    busy.value = true;
    const still = !!motion?.matches;
    finish = () => {
      finish = undefined;
      settle(next ? 'local' : 'star');
    };
    if (next) {
      local.open();
      const across = layer.value === 'local';
      local.keep(across);
      const first = local.load(false);
      if (across) await goAcross(next, first, alive);
      else if (!still) await goIn(next, first, alive);
    } else if (before) await goOut(before, still, onTheWay, alive);
    if (!alive()) return false;
    finish?.();
    return true;
  };

  // ---------- 过渡完了，同一次还没停的滚动不算 ----------
  let last = -Infinity;
  /** 过渡以后已经停过一次 */
  let quiet = true;
  const swallow = (event: WheelEvent) => {
    const stage = star.box.value?.parentElement;
    const at = event.target as Node | null;
    const onMap = at === stage || !!star.box.value?.contains(at) || !!local.box.value?.contains(at);
    if (!onMap) return;
    const now = performance.now();
    const locked = busy.value && !travelling.value;
    if (now - last >= PAUSE_MS && !locked) quiet = true;
    last = now;
    if (quiet && !locked) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  // ---------- 到头后的提示，提前加载 ----------
  const edge = shallowRef<{ layer: Layer; share: number }>();
  const centre = ref<number>();
  let fading: ReturnType<typeof setTimeout> | undefined;
  let dwelling: ReturnType<typeof setTimeout> | undefined;
  /** 继续缩放会去哪里；没有星系时不提示 */
  const hint = computed(() => {
    const now = edge.value;
    if (!now || busy.value || now.layer !== layer.value) return undefined;
    if (now.layer === 'star' && !centre.value) return undefined;
    return { share: now.share, system: now.layer === 'star' ? centre.value : undefined };
  });
  const accept = () => {
    const now = hint.value;
    if (now) options.cross(now.system);
  };
  const pushed = (at: Layer, share: number | undefined) => {
    if (busy.value || at !== layer.value) return;
    clearTimeout(fading);
    edge.value = share === undefined ? undefined : { layer: at, share };
    if (share === undefined) return;
    fading = setTimeout(() => (edge.value = undefined), HINT_MS);
    // 快要出去了：没有星图的先建
    if (at === 'local') void star.open();
    if (share >= 1) accept();
  };
  const centred = (system: number | undefined) => {
    centre.value = system;
    clearTimeout(dwelling);
    if (system) dwelling = setTimeout(() => local.preload(system), DWELL_MS);
  };

  onMounted(() => {
    window.addEventListener('wheel', swallow, { capture: true, passive: false });
    if (options.first !== 'local') return;
    local.open();
    void local.load(true);
  });
  onBeforeUnmount(() => {
    ticket++;
    window.removeEventListener('wheel', swallow, { capture: true });
    clearTimeout(fading);
    clearTimeout(dwelling);
  });

  return {
    layer,
    busy,
    travelling,
    shows,
    go,
    finish: () => finish?.(),
    hint,
    accept,
    pushed,
    centred,
  };
}
