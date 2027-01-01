import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { pickLocale } from '@/core/sde/locale';
import { isHidden, marksOf, useAgents } from '@/modules/agents';
import { SHOW_REACH, showOf, type ShowState } from '@/modules/items';
import { planetKeyOfTypeID, type PlanetKey } from '@/modules/pi';
import type { MapMode } from '@/shared/route/types';
import { BodyCache } from '../domain/bodyCache';
import { distance, formatDistance } from '@/shared/orbit/camera';
import type { SkyStar } from '../domain/sky';
import {
  BODY_KINDS,
  type BodyKind,
  type SystemBodies,
  type SystemBody,
} from '../domain/systemBodies';
import type { MapMenuItem } from './MapMenu.vue';
import type { ClickKeys } from '@/shared/orbit/pointer';
import { NO_GATES, type GateView } from './gateView';
import type { GateBoards } from '../domain/gateBoards';
import { mayLower, slowQuality } from '@/shared/quality/quality';
import { agentNotes, tintedMarks } from './agentNotes';
import { lineColors } from './lineColors';
import { mapQuality } from '@/shared/quality/mapQuality';
import { otherSystems } from './otherSystems';
import { SystemMap, type BodyNote, type ModelProgress, type Stack } from './systemMap';

const PLANET_COLORS: Record<PlanetKey, string> = {
  temperate: '#6fae7f',
  ice: '#bfe3f2',
  gas: '#d8b48a',
  oceanic: '#4f8fd0',
  lava: '#e0663a',
  barren: '#a8927a',
  storm: '#8d9ad6',
  plasma: '#c77be0',
};
const colorOf = (body: SystemBody): string => {
  if (body.kind === 'moon') return '#9aa3b2';
  const key = planetKeyOfTypeID(body.typeID);
  return key ? PLANET_COLORS[key] : '#8b8f98';
};

/** 星系里面的那一层：实体的加载、选中、测距、隐藏、重叠列表和右键菜单。进出由 MapView 决定 */
export function useLocalMap(options: {
  inside: Readonly<Ref<number | undefined>>;
  mode: Readonly<Ref<MapMode>>;
  /** 官方名称用的语言 */
  lang: Readonly<Ref<string>>;
  container: Readonly<Ref<HTMLElement | undefined>>;
  /** 选中了一个实体 */
  onSelect: () => void;
  /** 点了空白处 */
  onClear: () => void;
  /** 选中的别的星系，在图上突出 */
  chosen: () => number | undefined;
  /** 展开右侧面板 */
  onDetail: () => void;
  /** 去别的星系里面，可以选中其中一个实体 */
  enter: (system: number, body?: number) => void;
  /** 回到星图，选中一个星系 */
  leave: (system: number) => void;
  openMenu: (
    page: { x: number; y: number },
    title: string,
    items: (MapMenuItem | 'line')[],
  ) => void;
  onPress: () => void;
  onTurn: (degrees: number) => void;
  onEdge: (share: number | undefined) => void;
  /** 星门连线和路线 */
  gates: (data: SystemBodies) => GateView;
  /** 星门牌子上放什么 */
  boards: (data: SystemBodies) => Promise<ReadonlyMap<number, GateBoards>>;
  /** 背景里的星系 */
  sky: () => readonly SkyStar[];
  /** 单击、双击、右键单击了连线或背景里的星系 */
  onLink: (system: number, keys: ClickKeys) => void;
  onEnter: (system: number) => void;
  onLinkMenu: (system: number, page: { x: number; y: number }) => void;
}) {
  const { inside, mode, lang, container } = options;
  const i18n = useI18n();
  const router = useRouter();
  let map: SystemMap | undefined;

  const data = shallowRef<SystemBodies>();
  const state = ref<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  const systemName = computed(() => pickLocale(data.value?.system.name, lang.value));
  const byID = computed<ReadonlyMap<number, SystemBody>>(
    () => new Map((data.value?.bodies ?? []).map((body) => [body.id, body])),
  );
  /** 这个星系有的种类和数量 */
  const kinds = computed(() =>
    BODY_KINDS.flatMap((kind) => {
      const count = data.value?.bodies.filter((body) => body.kind === kind).length ?? 0;
      return count ? [[kind, count] as const] : [];
    }),
  );

  /** 还只能画图标的模型 */
  const models = shallowRef<ModelProgress>();
  const selected = ref<number>();
  const reference = ref<number>();
  const selectedBody = computed(() => byID.value.get(selected.value ?? 0));
  /** 没有设置测距起点时，距离从恒星算 */
  const referenceBody = computed(() =>
    byID.value.get(reference.value ?? data.value?.system.starID ?? 0),
  );
  const hidden = ref<ReadonlySet<BodyKind>>(new Set());
  const labels = ref(true);
  /** 列表里展开了的行星 */
  const opened = ref<ReadonlySet<number>>(new Set());
  const listed = computed(() =>
    (data.value?.bodies ?? []).filter((body) => !hidden.value.has(body.kind)),
  );

  const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  /** 按钮放的特效：放到哪一步 */
  const shows = shallowRef<ReadonlyMap<number, ShowState | undefined>>(new Map());
  /** 选中的实体有哪种特效。烟花要会动才放得了 */
  const show = computed(() => {
    const kind = selectedBody.value && showOf(selectedBody.value);
    if (!kind || (kind === 'fireworks' && (still || !mapQuality.value.items.motion))) {
      return undefined;
    }
    return { kind, state: shows.value.get(selectedBody.value!.id) };
  });
  const press = () => {
    const [body, now] = [selectedBody.value, show.value];
    if (body && now) map?.press(body.id, now.kind, SHOW_REACH[now.kind], now.state !== 'on');
  };

  const select = (id: number, focus = false) => {
    selected.value = id;
    options.onSelect();
    if (focus) map?.focus(id);
  };
  /** 把选中的置中，放大到看得出模型，视角恢复成刚打开时的角度；没有选中时回到整个星系 */
  const recenter = () => {
    if (selectedBody.value) map?.focus(selectedBody.value.id, { level: true, model: true });
    else map?.reset();
  };

  // ---------- 叠在一起的实体 ----------
  const stack = shallowRef<Stack>();
  let closing: ReturnType<typeof setTimeout> | undefined;
  const keepStack = () => clearTimeout(closing);
  /** 移开后留一会儿，好移到列表上 */
  const showStack = (next: Stack | undefined, now = false) => {
    keepStack();
    if (next || now) stack.value = next;
    else closing = setTimeout(() => (stack.value = undefined), 250);
  };
  /** 手指滚动列表后抬起也算离开，不收 */
  const leaveStack = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') showStack(undefined);
  };
  const pickRow = (id: number) => {
    select(id);
    showStack(undefined, true);
  };
  /** 收起列表；本来开着时返回 true */
  const closeStack = () => {
    const was = !!stack.value;
    showStack(undefined, true);
    return was;
  };

  // ---------- 右键菜单 ----------
  const openMenu = (id: number | undefined, page: { x: number; y: number }) => {
    const t = i18n.t;
    const body = byID.value.get(id ?? 0);
    const items: (MapMenuItem | 'line')[] = [];
    const add = (label: string, run: () => void) => items.push({ label, run });
    if (body) {
      add(t('map.menu.detail'), () => {
        select(body.id);
        options.onDetail();
      });
      add(t('map.menu.center'), () => {
        select(body.id);
        map?.center(body.id);
      });
      add(t('map.local.focus'), () => {
        select(body.id);
        map?.focus(body.id, { close: true });
      });
      items.push('line');
      const measuring = body.id === reference.value;
      add(t(measuring ? 'map.local.clearReference' : 'map.local.setReference'), () => {
        reference.value = measuring ? undefined : body.id;
      });
      if (body.kind === 'planet' && planetKeyOfTypeID(body.typeID)) {
        add(t('map.planets.openPi'), () =>
          router.push({ name: 'pi', query: { tab: 'planet', system: inside.value } }),
        );
      }
      const to = body.destination;
      if (to) {
        items.push('line');
        add(t('map.local.enter', { name: to.name }), () => options.enter(to.systemID, to.gateID));
        add(t('map.local.showOnMap'), () => options.leave(to.systemID));
      }
    } else {
      add(t('map.menu.reset'), () => map?.reset());
      add(t('map.local.showOnMap'), () => inside.value && options.leave(inside.value));
    }
    options.openMenu(page, body?.name ?? '', items);
  };

  // ---------- 数据 ----------
  const cache = new BodyCache();
  let latest = 0;
  /** 第一批到了没有 */
  let arrived = false;
  /** 进来的过渡播完了没有；直接打开的没有过渡 */
  let settled = true;
  let direct = true;
  /** 图上先留着原来的实体 */
  let kept = false;
  /** 图上现在是哪个星系：换星系时比 `inside` 晚，等画面开始移动才换 */
  let shown = inside.value;
  const gates = computed(() => (data.value ? options.gates(data.value) : NO_GATES));
  const putGates = () => {
    if (!kept) map?.setGates(gates.value, lineColors.value);
  };
  const putSky = () => {
    if (!kept) map?.setSky(options.sky(), shown, otherSystems.value);
  };
  const put = () => {
    if (!kept) shown = inside.value;
    // 最后一批到的时候 state 还是 loading
    const waiting = data.value?.loading ?? state.value === 'loading';
    if (!kept) map?.setBodies(data.value?.bodies ?? [], waiting);
    putGates();
    putSky();
  };
  /**
   * 对准选中的实体；没有选中时看整个星系。卫星到齐之后行星周围的范围才知道，
   * 所以每批都重新对准，直到用户自己动过视角。
   */
  const aim = (late: boolean) => {
    if (map?.touched) return;
    const target = selectedBody.value;
    // 星门周围没有别的东西，从相邻星系跳过来时看整个星系更有用
    if (target && target.kind !== 'gate') {
      map?.focus(target.id);
    } else if (late && direct) map?.reset();
    else if (late) map?.open();
  };
  /** `fresh`：换了星系，要重新取景；否则（重试、换语言）保持当前视角 */
  const load = (fresh: boolean) => {
    const id = inside.value;
    const ticket = ++latest;
    if (!id) return;
    state.value = 'loading';
    if (fresh) {
      arrived = false;
      data.value = undefined;
      put();
      if (map) map.touched = false;
    }
    cache
      .open(id, lang.value, (next) => {
        if (ticket !== latest) return;
        // 图上已经有了：到齐再换，免得卫星等先消失又出现
        if (!fresh && data.value && next.loading) return;
        data.value = next;
        put();
        const late = !arrived;
        arrived = true;
        if (settled && fresh) aim(late);
        // 还在滑过来：先按整个星系摆好，到了再对准选中的
        else if (late && !kept && !map?.touched) map?.open();
      })
      .then((result) => (result ? ('ready' as const) : ('missing' as const)))
      .catch(() => 'failed' as const)
      .then((result) => {
        if (ticket === latest) {
          state.value = result;
          if (!data.value) put();
        }
      });
  };
  /** 过渡播完了：第一批已经到了就对准选中的，没到的到了再说 */
  const settle = () => {
    settled = true;
    if (arrived) aim(false);
  };

  const syncSelection = () => {
    const [a, b] = [referenceBody.value, selectedBody.value];
    map?.setSelected(
      selected.value,
      reference.value,
      a && b ? formatDistance(distance(a.position, b.position), i18n.locale.value) : '',
    );
  };

  const putBoards = async () => {
    const now = data.value;
    if (!now) return;
    const boards = await options.boards(now);
    if (now.system === data.value?.system) map?.setBoards(boards);
  };
  const putQuality = () =>
    map?.setQuality(mapQuality.value.items, mayLower(mapQuality.value, 'medium'));
  watch(mapQuality, putQuality);

  // ---------- 空间站名字下面的代理人数量 ----------
  const { data: agents } = useAgents(() => !!inside.value && agentNotes.value);
  const marks = shallowRef<Awaited<ReturnType<typeof tintedMarks>>>();
  /** 只数默认会列的种类；读不到代理人数据时不写 */
  const notes = computed(() => {
    const out = new Map<number, BodyNote>();
    if (!inside.value || !agentNotes.value || !agents.value) return out;
    for (const { id, station } of data.value?.bodies ?? []) {
      const listed = station
        ? (agents.value.byStation.get(id) ?? []).filter((agent) => !isHidden(agent))
        : [];
      if (!listed.length) continue;
      const level = Math.max(...listed.map((agent) => agent.level));
      out.set(id, {
        text: i18n.t('agents.map.note', { count: listed.length, level }),
        marks: marksOf(listed).flatMap((mark) => marks.value?.get(mark) ?? []),
      });
    }
    return out;
  });
  const putNotes = () => map?.setNotes(notes.value);
  watch(notes, (now) => {
    putNotes();
    if (!now.size || marks.value) return;
    // 图标读不到时只写文字
    tintedMarks()
      .then((ready) => (marks.value = ready))
      .catch(() => undefined);
  });

  /** 第一次要看或要提前加载时才建；没在看的时候停着 */
  const start = () => {
    if (map || !container.value) return;
    map = new SystemMap(
      container.value,
      {
        onPick: (id) => {
          if (id !== undefined) return select(id);
          selected.value = undefined;
          options.onClear();
        },
        onMenu: openMenu,
        onStack: showStack,
        onPress: options.onPress,
        onTurn: options.onTurn,
        onEdge: options.onEdge,
        onLink: options.onLink,
        onEnter: options.onEnter,
        onLinkMenu: options.onLinkMenu,
        onBoards: () => void putBoards(),
        onLoading: (progress) => (models.value = progress),
        onShow: (id, state) => (shows.value = new Map(shows.value).set(id, state)),
        onSlow: () => (mapQuality.value = slowQuality('medium')),
      },
      colorOf,
    );
    map.setMode(mode.value);
    map.setHidden(hidden.value, labels.value);
    putNotes();
    putQuality();
    syncSelection();
    map.setChosen(options.chosen());
    if (!inside.value) map.pause();
  };

  /** 换星系之前调用：带着要选中的实体和测距起点过去 */
  const prepare = (body?: number, from?: number) => {
    selected.value = body;
    reference.value = from;
    opened.value = new Set();
    showStack(undefined, true);
  };

  watch([selected, reference, data, () => i18n.locale.value], syncSelection);
  watch(options.chosen, (next) => map?.setChosen(next));
  watch(mode, (next) => map?.setMode(next));
  // 不在里面时不用算；进来时会一起给
  watch(
    () => (inside.value ? [gates.value, lineColors.value] : undefined),
    (now) => now && putGates(),
  );
  watch(
    () => (inside.value ? [options.sky(), otherSystems.value] : undefined),
    (now) => now && putSky(),
  );
  watch([hidden, labels], () => {
    showStack(undefined, true);
    map?.setHidden(hidden.value, labels.value);
  });
  watch(lang, () => load(false));
  onBeforeUnmount(() => {
    latest++;
    keepStack();
    map?.dispose();
  });

  return {
    data,
    state,
    models,
    systemName,
    byID,
    kinds,
    selected,
    reference,
    selectedBody,
    referenceBody,
    hidden,
    labels,
    opened,
    listed,
    stack,
    keepStack,
    leaveStack,
    closeStack,
    pickRow,
    select,
    show,
    press,
    recenter,
    prepare,
    openMenu,
    retry: () => load(false),
    reset: () => map?.reset(),
    /** 给过渡用的 */
    crossing: {
      box: container,
      map: () => map,
      open: () => {
        start();
        map?.resume();
        return map;
      },
      load: (now: boolean) => {
        direct = now;
        settled = now;
        load(true);
      },
      keep: (on: boolean) => {
        const release = kept && !on;
        kept = on;
        if (release) put();
      },
      settle,
      preload: (system: number) => {
        start();
        void cache.open(system, lang.value).catch(() => undefined);
      },
    },
    north: () => map?.faceNorth(),
    top: () => map?.lookDown(),
  };
}
