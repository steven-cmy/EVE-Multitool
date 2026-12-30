<script setup lang="ts">
import { Adjustments, Flame, Focus2, Movie, Palette, Puzzle, Ship } from '@vicons/tabler';
import { computed, onBeforeUnmount, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { esiGet } from '@/core/esi/get';
import { getImageUrl } from '@/core/images';
import { pickLocale, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { useEscapeFull } from '@/shared/hud/escapeFull';
import FullButton from '@/shared/hud/FullButton.vue';
import HudButton from '@/shared/hud/HudButton.vue';
import HudPanel from '@/shared/hud/HudPanel.vue';
import { filterByName } from '@/shared/names/filterByName';
import { preloadAllowed } from '@/shared/preload/preloadAllowed';
import QualityOptions from '@/shared/quality/QualityOptions.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { MarkKind } from '../preview/materials';
import type { DdsImage } from '../preview/dds';
import { Batch } from '../preview/downloads';
import DownloadProgress from '../preview/DownloadProgress.vue';
import { useFillBelow } from '../preview/fillBelow';
import type { FlightEnds } from '../preview/flight';
import FlightSlider from '../preview/FlightSlider.vue';
import { fireworksShow, JITA } from '../../../../../scripts/model-preview/shows.mjs';
import {
  loadModel,
  loadShow,
  loadShowTextures,
  loadParts,
  loadSkies,
  loadSkins,
  loadTexture,
  loadWreck,
  modelSize,
  modelUrls,
  EVENTS,
  type EventId,
  type ModelParts,
  type ModelSkin,
  type ModelSky,
  modelSubject,
  type ModelSubject,
  type Pose,
} from '../preview/modelApi';
import type { Flight, ModelScene, SceneView, ScenePart } from '../preview/ModelScene';
import { PARTS, switchEvent, usePreviewOptions } from '../preview/options';
import { NAMES, previewQuality, qualityOf, wantsCloud, WITHOUT } from '../preview/previewQuality';
import ShowButton from '../preview/ShowButton.vue';
import { preloadFiles } from '../preview/simple/preloadFiles';
import type { ShowState } from '../preview/simple/MapShows';
import { TurnCounter } from '../preview/spin';

/** 物品的 3D 预览；涂装许可证显示换上这款涂装的舰船 */
const props = defineProps<{ type: SdeType }>();

const langStore = useLanguageStore();
const { t } = useI18n();
const name = computed(() => pickLocale(props.type.name, langStore.getNameLang()));

type State = 'loading' | 'ready' | 'failed' | 'unsupported';
const state = ref<State>('loading');
const error = ref('');
const host = useTemplateRef<HTMLElement>('host');
const height = useFillBelow(useTemplateRef<HTMLElement>('stage'), 240);
const scene = shallowRef<ModelScene>();
let request: AbortController | undefined;
const batch = new Batch();
onBeforeUnmount(() => batch.end());

const KINDS: MarkKind[] = ['killmark', 'corporation', 'alliance'];
const options = usePreviewOptions();
const { shown } = options;

/** 正在看的船。涂装的选择不记：每次打开都是原版，许可证是它自己的涂装 */
const ship = ref<number>();
/** 涂装许可证适用的几艘船 */
const ships = shallowRef<ModelSubject['ships']>([]);
/** 三级战略巡洋舰能选的子系统，和四个位置现在各选了第几种外形 */
const parts = shallowRef<ModelParts | null>(null);
const chosen = ref<number[]>([]);
const partOptions = computed(() =>
  (parts.value?.slots ?? []).map(({ name: names, options: list }) => ({
    label: pickLocale(names, langStore.getNameLang()),
    options: list.map(({ variant, name: own }) => ({
      value: variant,
      label: pickLocale(own, langStore.getNameLang()),
    })),
  })),
);
const skins = shallowRef<ModelSkin[]>([]);
/** 0 是原版 */
const skin = ref(0);
const skinOptions = computed(() => [
  { id: 0, label: t('types.preview.noSkin') },
  ...skins.value.map(({ id, name: names }) => ({
    id,
    label: pickLocale(names, langStore.getNameLang()),
  })),
]);
/** 这艘船被击毁后的残骸，没有的没有按钮；和现在是不是在看残骸，不记 */
const wreck = shallowRef<Awaited<ReturnType<typeof loadWreck>>>();
const wrecked = ref(false);
const wreckName = computed(() => pickLocale(wreck.value?.name, langStore.getNameLang()));
const switchWreck = () => {
  wrecked.value = !wrecked.value;
  panel.value = undefined;
  // 残骸和船大小差很多，视角重新摆
  void load();
};
/** 每种标记上次看的是第几处；还没看过是 -1 */
const looking = reactive<Record<MarkKind, number>>({ killmark: -1, corporation: -1, alliance: -1 });
const counts = shallowRef<Partial<Record<MarkKind, number>>>({});
const kinds = computed(() => KINDS.filter((kind) => counts.value[kind]));

/** 左下角打开的面板 */
type Panel = 'ships' | 'parts' | 'skins' | 'flight' | 'options';
const panel = ref<Panel>();
const openPanel = (name: Panel) => {
  panel.value = panel.value === name ? undefined : name;
};
const full = ref(false);
useEscapeFull(full, () => {
  const open = panel.value !== undefined;
  panel.value = undefined;
  return open;
});
/** 铺满窗口时后面的页面不滚动 */
watch(full, (on) => document.documentElement.classList.toggle('preview-full', on));
onBeforeUnmount(() => document.documentElement.classList.remove('preview-full'));

/** 飞行状态，不记：每次打开都停着。船体自带进出跃迁动画的才有跃迁 */
const flies = ref(false);
const ends = shallowRef<FlightEnds>({ docks: false, warps: false });
const flight = ref<Flight>(0);
const fly = (to: Flight) => {
  flight.value = to;
  scene.value?.fly(to);
};
/** 特效看击杀数，或者有击杀标记的才能改击杀数 */
const countsKills = ref(false);
const hasKills = computed(() => countsKills.value || Boolean(counts.value.killmark));
/** 清空了不算，留着原来的数 */
const setKills = (count: number | null) => {
  if (count !== null) options.kills = count;
};

/** 船体和装备自带的动画：几种姿势、机库门、装填。都不记，每次打开是平时的样子 */
const poses = shallowRef<Pose[]>([]);
const pose = ref<Pose>('normal');
const hasDoors = ref(false);
const doorsOpen = ref(false);
/** 星门能启动和关掉，记在本机 */
const hasGate = ref(false);
const openGate = (on: boolean) => {
  options.gate = on;
  scene.value?.openGate(on);
};
/** 这个模型能打开的活动特效 */
const events = shallowRef<EventId[]>([]);
const openEvent = (id: EventId, on: boolean) => {
  switchEvent(options.events, id, on);
  void load(Boolean(scene.value));
};
const reloads = ref(false);
/** 能放烟花 */
const fireworks = ref(false);
const animated = computed(
  () =>
    flies.value ||
    hasKills.value ||
    poses.value.length > 1 ||
    hasDoors.value ||
    reloads.value ||
    fireworks.value,
);
/** 采矿器、打捞器这类：开火的动画就是在工作 */
const TOOL_GROUPS = new Set([54, 464, 483, 650, 737, 1122, 1887, 2004, 2018, 4138]);
const poseLabel = (item: Pose) => {
  if (item === 'fire' && TOOL_GROUPS.has(props.type.groupID)) return 'active';
  // 炮台平时是展开的
  if (item === 'normal' && poses.value.includes('packed')) return 'siege';
  return item;
};
const take = (to: Pose) => {
  pose.value = to;
  scene.value?.take(to);
};
const openDoors = (on: boolean) => {
  doorsOpen.value = on;
  scene.value?.open(on);
};
/** Jita 4-4 的节日烟花：按一下放一轮 */
const firing = ref<ShowState>();
const launch = async () => {
  const current = scene.value;
  if (!current) return;
  firing.value = 'loading';
  /** 等的时候可能换了物品，或者重新打开了预览 */
  const same = () => scene.value === current;
  try {
    const data = await loadShow(fireworksShow());
    const textures = await loadShowTextures(data);
    if (!same()) return;
    firing.value = 'on';
    await current.launch(data, textures);
    if (same()) firing.value = undefined;
  } catch (reason) {
    console.error('[model preview] cannot play the fireworks:', reason);
    if (same()) firing.value = 'failed';
  }
};
const reload = () => {
  scene.value?.reload();
  pose.value = scene.value?.posture ?? pose.value;
};

/** 可以换的天空盒：打开选项时才读清单 */
const SKY_KINDS = ['region', 'wormhole', 'abyssal', 'other'] as const;
const skies = shallowRef<ModelSky[]>([]);
const defaultSky = ref('');
const skyBusy = ref(false);
let skyTurn = 0;
let skyImage: { path: string; image: DdsImage } | undefined;
const readSkies = async () => {
  if (skies.value.length > 0) return;
  try {
    skies.value = await loadSkies();
  } catch (reason) {
    console.error('[model preview] cannot read the skyboxes:', reason);
  }
};
watch(panel, (open) => {
  if (open === 'options') void readSkies();
});
const skyLabel = ({ id, names }: ModelSky) =>
  names.map((item) => pickLocale(item, langStore.getNameLang())).join(' / ') || id.toUpperCase();
const skyOptions = computed(() => {
  const first = skies.value.find(({ path }) => path === defaultSky.value);
  return [
    {
      value: '',
      label: first
        ? t('types.preview.skyDefault', { name: skyLabel(first) })
        : t('types.preview.noSkin'),
    },
    ...SKY_KINDS.map((kind) => ({
      type: 'group' as const,
      key: kind,
      label: t(`types.preview.skies.${kind}`),
      children: skies.value
        .filter((item) => item.kind === kind)
        .map((item) => ({ value: item.path, label: skyLabel(item) })),
    })),
  ];
});
/** 读换过的天空盒；读不到时用默认的 */
const chosenSky = async (): Promise<DdsImage | undefined> => {
  const path = options.sky;
  if (!path) return undefined;
  if (skyImage?.path === path) return skyImage.image;
  try {
    const image = await loadTexture(path);
    skyImage = { path, image };
    return image;
  } catch (reason) {
    console.error('[model preview] cannot read the skybox:', reason);
    if (options.sky === path) options.sky = '';
    return undefined;
  }
};
const chooseSky = async (path: string) => {
  options.sky = path;
  const turn = ++skyTurn;
  skyBusy.value = true;
  batch.begin();
  const image = (await chosenSky()) ?? defaultImage;
  // 读的时候可能又换了一个
  if (turn !== skyTurn) return;
  skyBusy.value = false;
  if (image) scene.value?.setSky(image);
};
let defaultImage: DdsImage | undefined;

/** 转船计数：超过 10 圈才显示。换涂装、进出全屏接着数，离开就清零 */
let counter = new TurnCounter();
const turns = ref(0);

const clear = () => {
  request?.abort();
  stopWreck();
  scene.value?.dispose();
  scene.value = undefined;
};

const openEvents = () => EVENTS.filter((id) => options.events[id]);

let stopWreck = () => {};
/**
 * 船画出来以后，在后台把它的残骸下载进浏览器缓存，点开时不用等。残骸是哪个另外读，可能比船先到也可能后到，
 * 两边都来叫一次。换船、换涂装、点开残骸和离开时停下，下载好的留着
 */
const preloadWreck = () => {
  if (state.value !== 'ready' || wrecked.value || !wreck.value || !preloadAllowed()) return;
  const target = { ship: wreck.value.id, events: openEvents() };
  const { textures } = previewQuality.value.items;
  stopWreck();
  stopWreck = preloadFiles([{ key: 'wreck', files: () => modelUrls(target, textures) }]);
};

/** `keep`：换涂装、换子系统时旧的先留着，新的接着用同一个视角 */
const load = async (keep = false) => {
  if (!keep) clear();
  request?.abort();
  stopWreck();
  const current = new AbortController();
  request = current;
  batch.end();
  state.value = 'loading';
  if (!keep) {
    counts.value = {};
    flies.value = countsKills.value = false;
    ends.value = { docks: false, warps: false };
    flight.value = 0;
    poses.value = [];
    hasDoors.value = doorsOpen.value = reloads.value = hasGate.value = fireworks.value = false;
    events.value = [];
    for (const kind of KINDS) looking[kind] = -1;
  }
  const failed = (kind: State, reason: unknown) => {
    if (current.signal.aborted) return;
    clear();
    console.error('[model preview]', reason);
    error.value = reason instanceof Error ? reason.message : String(reason);
    state.value = kind;
  };
  try {
    if (!ship.value) {
      const subject = await modelSubject(props.type.typeID);
      if (current.signal.aborted) return;
      if (!subject) throw new Error('no model');
      ships.value = subject.ships;
      skin.value = subject.skin ?? 0;
      board(subject.ships[0]!.id);
    }
    const target = {
      ...(wrecked.value && wreck.value
        ? { ship: wreck.value.id }
        : {
            ship: ship.value!,
            skin: skin.value || undefined,
            parts: chosen.value.join('') || undefined,
          }),
      events: openEvents(),
    };
    batch.begin(modelSize(target));
    const [data, { ModelScene, UnsupportedError }, sky] = await Promise.all([
      loadModel(target, current.signal, previewQuality.value.items.textures, wantsCloud()),
      import('../preview/ModelScene'),
      chosenSky(),
    ]);
    if (current.signal.aborted || !host.value) return;
    const old = scene.value;
    const view: SceneView | undefined = old?.view();
    try {
      scene.value = new ModelScene(
        host.value,
        data,
        () => failed('failed', 'WebGL context lost'),
        view,
        { sky, ...qualityOf() },
      );
      scene.value.onSpin = (radians) => (turns.value = counter.add(radians));
      old?.dispose();
    } catch (reason) {
      failed(reason instanceof UnsupportedError ? 'unsupported' : 'failed', reason);
      return;
    }
    counts.value = scene.value.counts();
    ends.value = { docks: scene.value.docks, warps: scene.value.warps };
    countsKills.value = scene.value.countsKills;
    flies.value = scene.value.flies;
    poses.value = scene.value.poses;
    pose.value = scene.value.posture;
    hasDoors.value = scene.value.hasDoors;
    reloads.value = scene.value.reloads;
    fireworks.value = props.type.typeID === JITA && scene.value.plays;
    firing.value = undefined;
    hasGate.value = scene.value.hasGate;
    scene.value.openGate(options.gate);
    events.value = data.recipe.events;
    defaultSky.value = data.recipe.sky;
    defaultImage = data.textures.get(data.recipe.sky);
    // 换涂装的途中可能又换了状态；换上的没有停靠或跃迁时改成停着
    const { docks, warps } = ends.value;
    const gone = (flight.value === 'docked' && !docks) || (flight.value === 'warp' && !warps);
    fly(flies.value && !gone ? flight.value : 0);
    for (const part of PARTS) scene.value.show(part, shown[part]);
    scene.value.setKills(options.kills);
    showLogos();
    state.value = 'ready';
    preloadWreck();
  } catch (reason) {
    failed('failed', reason);
  }
};

/** 换成看哪艘船：它的残骸、涂装和子系统另外读 */
const board = (id: number) => {
  ship.value = id;
  wreck.value = undefined;
  wrecked.value = false;
  skins.value = [];
  parts.value = null;
  chosen.value = [];
  const own =
    <T,>(use: (found: T) => void) =>
    (found: T) => {
      if (ship.value === id) use(found);
    };
  loadWreck(id).then(
    own((found) => {
      wreck.value = found;
      preloadWreck();
    }),
    (reason) => console.error('[model preview] cannot read the wreck:', reason),
  );
  loadSkins(id).then(
    own((found) => (skins.value = found)),
    (reason) => console.error('[model preview] cannot read the SKINs:', reason),
  );
  loadParts(id).then(
    own((found) => {
      parts.value = found;
      if (found) chosen.value = found.chosen;
    }),
    (reason) => console.error('[model preview] cannot read the subsystems:', reason),
  );
};
const chooseShip = (id: number) => {
  if (id === ship.value) return;
  board(id);
  void load();
};
const choosePart = (slot: number, variant: number) => {
  chosen.value = chosen.value.map((old, i) => (i === slot ? variant : old));
  void load(Boolean(scene.value));
};

const toggle = (part: ScenePart, on: boolean) => {
  shown[part] = on;
  scene.value?.show(part, on);
};
const wear = (id: number) => {
  skin.value = id;
  void load(Boolean(scene.value));
};
watch(previewQuality, ({ items, chosen }, { items: old }) => {
  // 自动降档时不重新下载贴图，那时已经画得慢了；下次打开才用小的
  const more = items.textures !== old.textures || (wantsCloud() && scene.value?.lacksCloud);
  if (chosen && more) void load(Boolean(scene.value));
  else scene.value?.setQuality(items);
});
watch(
  () => options.kills,
  (count) => scene.value?.setKills(count),
);

/** 登录了用当前角色的军团和联盟；没登录、没有联盟、读不到时用默认徽标 */
const tokenStore = useTokenStore();
const member = shallowRef<{ corporation_id?: number; alliance_id?: number }>({});
const showLogos = () => {
  const logo = (category: 'corporations' | 'alliances', id: number | undefined) =>
    id ? getImageUrl({ category, id, size: 256 }) : undefined;
  scene.value?.setLogo('corporation', logo('corporations', member.value.corporation_id));
  scene.value?.setLogo('alliance', logo('alliances', member.value.alliance_id));
};
watch(
  () => tokenStore.activeId,
  async (id) => {
    let found = {};
    if (id) {
      try {
        found = (await esiGet('/characters/{character_id}', { path: { character_id: id } })).data;
      } catch (reason) {
        console.warn('[model preview] cannot read the character:', reason);
      }
    }
    if (tokenStore.activeId !== id) return;
    member.value = found;
    showLogos();
  },
  { immediate: true },
);
/** 转到下一处；没打开的先打开 */
const next = (kind: MarkKind) => {
  if (!shown[kind]) toggle(kind, true);
  looking[kind] = (looking[kind] + 1) % (counts.value[kind] ?? 1);
  scene.value?.lookAt(kind, looking[kind]);
};

watch(
  [() => props.type.typeID, host],
  ([, element]) => {
    ship.value = undefined;
    wreck.value = undefined;
    wrecked.value = false;
    ships.value = [];
    skins.value = [];
    parts.value = null;
    panel.value = undefined;
    counter = new TurnCounter();
    turns.value = 0;
    if (element) void load();
  },
  { immediate: true, flush: 'post' },
);
onBeforeUnmount(clear);
</script>

<template>
  <div class="preview">
    <div
      ref="stage"
      class="preview-stage"
      :class="{ full }"
      :style="{ height: `${height}px` }"
      data-test="preview-stage"
    >
      <div
        v-show="state === 'loading' || state === 'ready'"
        ref="host"
        class="preview-canvas"
        :class="{ 'is-old': state === 'loading' }"
        role="application"
        tabindex="0"
        :aria-label="$t('types.preview.label', { name: wrecked ? wreckName : name })"
      />
      <DownloadProgress
        v-if="state === 'loading' || (state === 'ready' && skyBusy)"
        class="preview-over"
        :batch="batch"
      />
      <p v-else-if="state === 'unsupported'" class="preview-over" role="alert">
        {{ $t('types.preview.unsupported') }}
      </p>
      <div v-else-if="state === 'failed'" class="preview-over" role="alert">
        <p>{{ $t('types.preview.failed', { error }) }}</p>
        <n-button size="small" @click="load()">{{ $t('types.retry') }}</n-button>
      </div>

      <div class="preview-hud is-left" :class="{ 'has-link': wrecked }">
        <HudPanel v-if="panel === 'ships'" class="preview-panel" data-test="preview-ships">
          <fieldset>
            <legend>{{ $t('types.preview.ship') }}</legend>
            <button
              v-for="option in ships"
              :key="option.id"
              type="button"
              class="preview-skin"
              :class="{ on: option.id === ship }"
              :aria-pressed="option.id === ship"
              @click="chooseShip(option.id)"
            >
              {{ pickLocale(option.name, langStore.getNameLang()) }}
            </button>
          </fieldset>
        </HudPanel>
        <HudPanel
          v-else-if="panel === 'parts'"
          class="preview-panel preview-parts"
          data-test="preview-parts"
        >
          <label v-for="(slot, i) in partOptions" :key="i">
            {{ slot.label }}
            <n-select
              :value="chosen[i]"
              :options="slot.options"
              size="small"
              filterable
              :filter="filterByName"
              @update:value="choosePart(i, $event)"
            />
          </label>
        </HudPanel>
        <HudPanel v-else-if="panel === 'skins'" class="preview-panel" data-test="preview-skins">
          <fieldset>
            <legend>{{ $t('types.preview.skin') }}</legend>
            <button
              v-for="option in skinOptions"
              :key="option.id"
              type="button"
              class="preview-skin"
              :class="{ on: option.id === skin }"
              :aria-pressed="option.id === skin"
              @click="wear(option.id)"
            >
              {{ option.label }}
            </button>
          </fieldset>
        </HudPanel>
        <HudPanel v-else-if="panel === 'options'" class="preview-panel" data-test="preview-options">
          <div v-for="kind in kinds" :key="kind" class="preview-row">
            <n-checkbox :checked="shown[kind]" @update:checked="toggle(kind, $event)">
              {{ $t(`types.preview.${kind}`) }}
            </n-checkbox>
            <n-button class="preview-find" size="tiny" @click="next(kind)">
              {{
                looking[kind] < 0
                  ? $t('types.preview.find', { count: counts[kind] })
                  : $t('types.preview.next', { index: looking[kind] + 1, count: counts[kind] })
              }}
            </n-button>
          </div>
          <div class="preview-row">
            <n-checkbox
              :checked="shown.sky"
              :disabled="state !== 'ready'"
              data-test="preview-sky"
              @update:checked="toggle('sky', $event)"
            >
              {{ $t('types.preview.sky') }}
            </n-checkbox>
          </div>
          <n-select
            v-if="shown.sky"
            :value="options.sky"
            :options="skyOptions"
            size="small"
            filterable
            :filter="filterByName"
            :disabled="state !== 'ready'"
            :input-props="{ 'aria-label': $t('types.preview.sky') }"
            data-test="preview-skies"
            @update:value="chooseSky"
          />
          <div v-if="hasGate" class="preview-row">
            <n-checkbox :checked="options.gate" data-test="preview-gate" @update:checked="openGate">
              {{ $t('types.preview.gate') }}
            </n-checkbox>
          </div>
          <fieldset v-if="events.length > 0" data-test="preview-events">
            <legend>{{ $t('types.preview.events.title') }}</legend>
            <div v-for="id in events" :key="id" class="preview-row">
              <n-checkbox
                :checked="options.events[id]"
                :data-test="`preview-event-${id}`"
                @update:checked="openEvent(id, $event)"
              >
                {{ $t(`types.preview.events.${id}`) }}
              </n-checkbox>
            </div>
          </fieldset>
          <QualityOptions v-model="previewQuality" :without="WITHOUT" :names="NAMES" />
        </HudPanel>
        <HudPanel v-else-if="panel === 'flight'" class="preview-panel" data-test="preview-flight">
          <fieldset v-if="flies">
            <legend>{{ $t('types.preview.motion') }}</legend>
            <FlightSlider :value="flight" :ends="ends" @update="fly" />
          </fieldset>
          <div v-if="hasKills" class="preview-row">
            {{ $t('types.preview.kills') }}
            <n-input-number
              :value="options.kills"
              class="preview-kills"
              size="tiny"
              :min="0"
              :max="999"
              :precision="0"
              :update-value-on-input="false"
              :input-props="{ 'aria-label': $t('types.preview.kills') }"
              data-test="preview-kills"
              @update:value="setKills"
            />
          </div>
          <fieldset v-if="poses.length > 1 || reloads">
            <legend>{{ $t('types.preview.pose') }}</legend>
            <template v-if="poses.length > 1">
              <button
                v-for="item in poses"
                :key="item"
                type="button"
                class="preview-skin"
                :class="{ on: item === pose }"
                :aria-pressed="item === pose"
                :data-test="`preview-pose-${item}`"
                @click="take(item)"
              >
                {{ $t(`types.preview.poses.${poseLabel(item)}`) }}
              </button>
            </template>
            <button
              v-if="reloads"
              type="button"
              class="preview-skin"
              data-test="preview-reload"
              @click="reload"
            >
              {{ $t('types.preview.reload') }}
            </button>
          </fieldset>
          <n-checkbox
            v-if="hasDoors"
            :checked="doorsOpen"
            :disabled="flight === 'warp'"
            data-test="preview-doors"
            @update:checked="openDoors"
          >
            {{ $t('types.preview.doors') }}
          </n-checkbox>
          <ShowButton v-if="fireworks" kind="fireworks" :state="firing" @press="launch" />
        </HudPanel>
        <TypeLabel
          v-if="wrecked && wreck"
          class="preview-wreck"
          :type-id="wreck.id"
          :name="wreckName"
          data-test="preview-wreck-link"
        />
        <div class="preview-buttons">
          <HudButton
            v-if="ships.length > 1 && !wrecked"
            :icon="Ship"
            :label="$t('types.preview.ship')"
            :on="panel === 'ships'"
            :expanded="panel === 'ships'"
            data-test="preview-open-ships"
            @click="openPanel('ships')"
          />
          <HudButton
            v-if="wreck"
            :icon="Flame"
            :label="$t('types.preview.wreck')"
            toggle
            :on="wrecked"
            data-test="preview-wreck"
            @click="switchWreck"
          />
          <HudButton
            v-if="parts && !wrecked"
            :icon="Puzzle"
            :label="$t('types.preview.parts')"
            :on="panel === 'parts'"
            :expanded="panel === 'parts'"
            data-test="preview-open-parts"
            @click="openPanel('parts')"
          />
          <HudButton
            v-if="skins.length > 0 && !wrecked"
            :icon="Palette"
            :label="$t('types.preview.skin')"
            :on="panel === 'skins'"
            :expanded="panel === 'skins'"
            data-test="preview-open-skins"
            @click="openPanel('skins')"
          />
          <HudButton
            :icon="Adjustments"
            :label="$t('types.preview.options')"
            :on="panel === 'options'"
            :expanded="panel === 'options'"
            data-test="preview-open-options"
            @click="openPanel('options')"
          />
          <HudButton
            v-if="animated"
            :icon="Movie"
            :label="$t('types.preview.flight')"
            :on="panel === 'flight'"
            :expanded="panel === 'flight'"
            data-test="preview-open-flight"
            @click="openPanel('flight')"
          />
        </div>
      </div>
      <span
        v-if="turns > 10"
        class="preview-turns"
        :class="{ gold: turns > 1000 }"
        data-test="preview-turns"
        >{{ turns }}</span
      >
      <div class="preview-hud is-right">
        <div class="preview-buttons">
          <HudButton
            :icon="Focus2"
            :label="$t('types.preview.home')"
            data-test="preview-home"
            @click="scene?.home()"
          />
          <FullButton v-model="full" data-test="preview-full" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.preview {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.preview-stage {
  position: relative;
  overflow: hidden;
  container-type: size;
  background: radial-gradient(circle at 50% 45%, #1c2229, #0b0d10 75%);
}

/* 铺满窗口，盖住页头；按钮留在画面里 */
.preview-stage.full {
  position: fixed;
  inset: 0;
  z-index: 1000;
  height: auto !important;
}

.preview-canvas {
  position: absolute;
  inset: 0;
  cursor: grab;
}

.preview-canvas:active {
  cursor: grabbing;
}

.preview-canvas.is-old {
  opacity: 0.45;
}

.preview-canvas :deep(canvas) {
  position: absolute;
  inset: 0;
  display: block;
  touch-action: none;
}

.preview-over {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--s4);
  margin: 0;
  padding: var(--s5);
  text-align: center;
  overflow-wrap: anywhere;
}

.preview-over p {
  margin: 0;
}

/* 左下角和右下角的按钮，和星图一样；空的地方不挡住拖动 */
.preview-hud {
  position: absolute;
  bottom: var(--s2);
  pointer-events: none;
}

.preview-hud > * {
  pointer-events: auto;
}

.preview-hud.is-left {
  left: var(--s2);
}

.preview-hud.is-right {
  right: var(--s2);
}

/* 转船计数，小小的在正下方 */
.preview-turns {
  position: absolute;
  bottom: var(--s3);
  left: 50%;
  font-size: var(--t-sm);
  font-variant-numeric: tabular-nums;
  color: rgb(255 255 255 / 0.55);
  text-shadow: 0 0 3px #000;
  transform: translateX(-50%);
  pointer-events: none;
}

/* 铺满窗口时窗口底边正中有开发工具的按钮，让开它 */
.full .preview-turns {
  bottom: 44px;
}

.preview-turns.gold {
  color: #ffd75e;
  text-shadow:
    0 0 4px #ffb300,
    0 0 12px rgb(255 170 0 / 0.8);
}

.preview-buttons {
  display: flex;
  width: max-content;
}

/* 正在看的残骸，按钮上面一行 */
.preview-hud.is-left {
  --link-height: 0px;
}

.preview-hud.is-left.has-link {
  --link-height: 28px;
}

.preview-wreck {
  box-sizing: border-box;
  width: max-content;
  max-width: calc(100cqw - var(--s2) * 2);
  height: var(--link-height);
  padding: 0 var(--s2);
  font-size: var(--t-sm);
  background: rgb(11 15 22 / 0.9);
}

.preview-wreck :deep(span) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-panel {
  max-height: calc(100cqh - 32px - var(--link-height) - var(--s2) * 3);
}

/* 窄画面里面板只占下半边，看得到船 */
@container (max-width: 600px) {
  .preview-panel {
    max-height: max(
      45cqh - var(--link-height),
      min(170px, 100cqh - 32px - var(--link-height) - var(--s2) * 3)
    );
  }
}

.preview-parts {
  display: grid;
  gap: var(--s2);
  width: 260px;
  font-size: var(--t-sm);
}

.preview-row {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: 24px;
}

.preview-find {
  margin-left: auto;
}

.preview-kills {
  width: 96px;
  margin-left: auto;
}

.preview-skin {
  display: block;
  width: 100%;
  padding: var(--s2);
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  color: #aeb7c6;
  background: none;
  border: 0;
  border-left: 2px solid transparent;
  cursor: pointer;
}

.preview-skin:hover {
  color: #fff;
  background: rgb(60 70 88 / 0.5);
}

.preview-skin.on {
  color: #fff;
  border-left-color: var(--accent);
}

.preview-skin:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
</style>

<style>
html.preview-full {
  overflow: hidden;
}
</style>
