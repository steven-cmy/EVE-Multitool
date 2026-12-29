import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { pickLocale } from '@/core/sde/locale';
import { planetKeyOfTypeID, type PlanetKey } from '@/modules/pi';
import type { MapMode } from '@/shared/route/types';
import { distance, formatDistance } from '../domain/orbit';
import {
  BODY_KINDS,
  loadSystemBodies,
  type BodyKind,
  type SystemBodies,
  type SystemBody,
} from '../domain/systemBodies';
import type { MapMenuItem } from './MapMenu.vue';
import { SystemMap, type Stack } from './systemMap';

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
  let latest = 0;
  /** `fresh`：换了星系，要重新取景；否则（重试、换语言）保持当前视角 */
  const load = async (fresh: boolean) => {
    const id = inside.value;
    const ticket = ++latest;
    if (!id) return;
    let framed = !fresh;
    state.value = 'loading';
    if (fresh) {
      data.value = undefined;
      map?.setBodies([], false);
      if (map) map.touched = false;
    }
    try {
      const result = await loadSystemBodies(id, lang.value, (next) => {
        if (ticket !== latest) return;
        // 图上已经有了：到齐再换，免得卫星等先消失又出现
        if (!fresh && data.value && next.loading) return;
        data.value = next;
        map?.setBodies(next.bodies, !framed);
        framed = true;
        // 卫星到齐之后行星周围的范围才知道，所以每批都重新对准，直到用户自己动过视角
        // 星门周围没有别的东西，从相邻星系跳过来时看整个星系更有用
        const target = byID.value.get(selected.value ?? 0);
        if (fresh && target && target.kind !== 'gate' && !map?.touched) map?.focus(target.id);
      });
      if (ticket === latest) state.value = result ? 'ready' : 'missing';
    } catch {
      if (ticket === latest) state.value = 'failed';
    }
  };

  const syncSelection = () => {
    const [a, b] = [referenceBody.value, selectedBody.value];
    map?.setSelected(
      selected.value,
      reference.value,
      a && b ? formatDistance(distance(a.position, b.position), i18n.locale.value) : '',
    );
  };

  const start = () => {
    if (map || !container.value) return;
    map = new SystemMap(
      container.value,
      {
        onPick: (id) => (id === undefined ? (selected.value = undefined) : select(id)),
        onMenu: openMenu,
        onStack: showStack,
        onPress: options.onPress,
        onTurn: options.onTurn,
      },
      colorOf,
    );
    map.setMode(mode.value);
    map.setHidden(hidden.value, labels.value);
    syncSelection();
  };

  /** 换星系之前调用：带着要选中的实体和测距起点过去 */
  const prepare = (body?: number, from?: number) => {
    selected.value = body;
    reference.value = from;
    opened.value = new Set();
    showStack(undefined, true);
  };

  // 容器要先挂上去才能画
  watch(
    [inside, container],
    ([id, box]) => {
      if (!box) return;
      if (id) start();
      void load(true);
    },
    { flush: 'post' },
  );
  watch([selected, reference, data, () => i18n.locale.value], syncSelection);
  watch(mode, (next) => map?.setMode(next));
  watch([hidden, labels], () => {
    showStack(undefined, true);
    map?.setHidden(hidden.value, labels.value);
  });
  watch(lang, () => void load(false));
  onBeforeUnmount(() => {
    latest++;
    keepStack();
    map?.dispose();
  });

  return {
    data,
    state,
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
    recenter,
    prepare,
    openMenu,
    retry: () => void load(false),
    reset: () => map?.reset(),
    north: () => map?.faceNorth(),
  };
}
