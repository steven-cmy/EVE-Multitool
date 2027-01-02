<template>
  <WormholeShell section="identify" :loading="!ready" :error="failed" @retry="reload">
    <div class="wh-filters">
      <ToggleChips
        :label="$t('wormhole.identify.to')"
        :options="destinations"
        :selected="[state.to]"
        @toggle="(to) => update({ to, tone: undefined, sky: undefined })"
      />
      <ToggleChips
        :label="$t('wormhole.identify.size')"
        :options="sizes"
        :selected="state.size ? [state.size] : []"
        @toggle="toggleSize"
      />
      <ToggleChips
        v-if="tones.length > 1"
        :label="$t('wormhole.identify.tone')"
        :options="tones"
        :selected="state.tone ? [state.tone] : []"
        @toggle="(tone) => update({ tone: state.tone === tone ? undefined : tone })"
      />
    </div>
    <div class="identify">
      <div class="identify-side">
        <div v-if="live && selected" class="identify-live" data-test="live">
          <LiveHole :name="nameOf(selected)" :look="look" @point="point">
            <template #default="{ shape }: { shape: HoleShape }">
              <ZoneMarks :shape="centered(shape)" :zone="zone" @pick="zone = $event" />
            </template>
          </LiveHole>
        </div>
        <div v-else class="identify-picture" data-test="picture">
          <ViewPicture
            v-if="selected"
            :pixels="pictures.get(selected.sky)"
            :label="nameOf(selected)"
          />
        </div>
        <div v-if="canLive" class="identify-modes">
          <ToggleChips
            :label="$t('wormhole.identify.view')"
            :options="views"
            :selected="[view]"
            @toggle="(next) => update({ view: next === 'picture' ? undefined : next })"
          />
          <template v-if="view === 'live'">
            <ToggleChips
              :label="$t('wormhole.identify.mass')"
              :options="masses"
              :selected="[mass]"
              @toggle="(next) => (mass = next)"
            />
            <ToggleChips
              :label="$t('wormhole.identify.age')"
              :options="ages"
              :selected="[age]"
              @toggle="(next) => (age = next)"
            />
          </template>
        </div>
        <div class="identify-facts">
          <div class="identify-name">
            <h2 v-if="selected" data-test="selected">{{ nameOf(selected) }}</h2>
            <HelpHint :label="$t('wormhole.identify.help')">
              <p>{{ $t('wormhole.identify.helpPicture') }}</p>
              <p v-if="canLive">{{ $t('wormhole.identify.helpLive') }}</p>
              <p>{{ $t('wormhole.identify.helpHalo') }}</p>
              <p>{{ $t('wormhole.identify.helpSimilar') }}</p>
              <p>{{ $t('wormhole.identify.helpSource') }}</p>
            </HelpHint>
          </div>
          <p v-if="selected && lookOf(selected)">{{ lookOf(selected) }}</p>
          <p v-if="similar.length" class="identify-similar">
            <span class="muted">{{ $t('wormhole.identify.similar') }}</span>
            <button
              v-for="view in similar"
              :key="view.sky"
              type="button"
              class="identify-link"
              @click="update({ sky: view.sky, tone: undefined })"
            >
              {{ nameOf(view) }}
            </button>
          </p>
          <p v-if="view === 'live' && selected" data-test="zone">
            <strong :class="`zone-${zone}`">{{ $t(`wormhole.identify.zone.${zone}`) }}</strong>
            {{ $t(`wormhole.identify.zoneText.${zone}`) }}
          </p>
          <ul class="identify-sizes">
            <li v-for="option in HALO_SIZES" :key="option">
              <button
                type="button"
                :aria-pressed="state.size === option"
                @click="toggleSize(option)"
              >
                <i :style="{ background: HALO_COLORS[option] }" />
                <b>{{ $t(`wormhole.identify.sizes.${option}`) }}</b>
                <span class="muted">{{ $t(SHIPS[option]) }}</span>
              </button>
            </li>
          </ul>
        </div>
      </div>
      <div class="identify-main">
        <p class="muted identify-count" role="status">
          {{ $t('wormhole.identify.count', { count: rows.length }) }}
        </p>
        <p v-if="!rows.length">{{ $t('wormhole.identify.none') }}</p>
        <ul class="identify-cards">
          <li v-for="view in rows" :key="view.sky">
            <button
              type="button"
              class="identify-card"
              :aria-pressed="view.sky === selected?.sky"
              @click="update({ sky: view.sky })"
            >
              <ViewPicture :pixels="pictures.get(view.sky)" :label="nameOf(view)" />
              <strong>{{ nameOf(view) }}</strong>
              <span v-if="lookOf(view)" class="muted">{{ lookOf(view) }}</span>
              <span v-else-if="similarTo(view).length" class="muted">{{
                $t('wormhole.identify.similarTo', { names: shortNames(similarTo(view)) })
              }}</span>
            </button>
          </li>
        </ul>
      </div>
    </div>
  </WormholeShell>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import type { WormholeSkies } from '../../../../scripts/wormholeSkies.mjs';
import { modelsAvailable } from '@/core/backend/models';
import { pickLocale } from '@/core/sde/locale';
import { LiveHole, type HoleLook, type HoleShape } from '@/modules/items';
import { keepOnBack } from '@/shared/back/pageMemory';
import HelpHint from '@/shared/ui/HelpHint.vue';
import ToggleChips from '@/shared/ui/ToggleChips.vue';
import { THERA } from '../domain/classes';
import { loadPictures, loadSkies, VIEW_SIZE, type Pictures } from '../domain/loadViews';
import {
  DESTINATIONS,
  HALO_COLORS,
  HALO_SIZES,
  identifyQuery,
  lookalikes,
  mainTones,
  parseIdentify,
  setOf,
  sizesByClass,
  TONES,
  VIEWS,
  viewsFor,
  zoneAt,
  type HaloSize,
  type IdentifyState,
  type WormholeView,
  type Zone,
  type ZoneShape,
} from '../domain/views';
import ViewPicture from './ViewPicture.vue';
import WormholeShell from './WormholeShell.vue';
import ZoneMarks from './ZoneMarks.vue';
import { useWormholes } from './useWormholes';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { data, error, load, lang, termName, className } = useWormholes();

/** 筛选和选中的图只存在网址里，方便分享和后退 */
const state = computed(() => parseIdentify(route.query));
const update = (patch: Partial<IdentifyState>) =>
  void router.replace({ query: identifyQuery({ ...state.value, ...patch }) });
const toggleSize = (size: HaloSize) => {
  zone.value = 'halo';
  update({ size: state.value.size === size ? undefined : size });
};
const zone = ref<Zone>('core');
keepOnBack('wormhole.identify.zone', zone);

const skies = shallowRef<WormholeSkies>();
const pictures = shallowRef<Pictures>(new Map());
const problem = ref<string>();
const failed = computed(() => error.value ?? problem.value);
const ready = computed(() => data.value && skies.value);
const loadViews = async () => {
  problem.value = undefined;
  const to = state.value.to;
  try {
    skies.value = await loadSkies();
    const loaded = await loadPictures(setOf(to));
    if (to === state.value.to) pictures.value = loaded;
  } catch (e) {
    problem.value = (e as Error).message;
  }
};
const reload = () => void Promise.all([load(), loadViews()]);
onMounted(loadViews);
watch(() => state.value.to, loadViews);

const SHIPS: Record<HaloSize, string> = {
  small: 'wormhole.ship.small',
  medium: 'wormhole.ship.medium',
  large: 'wormhole.ship.large',
  xl: 'wormhole.identify.ships.xl',
};
const destinations = computed(() =>
  DESTINATIONS.map((value) => ({
    value,
    label:
      value === 'pochven'
        ? termName('pochven')
        : value === 'high' || value === 'low' || value === 'null'
          ? t(`wormhole.space.${value}`)
          : t(`wormhole.identify.destination.${value}`),
  })),
);
const sizes = computed(() =>
  HALO_SIZES.map((value) => ({
    value,
    label: t(`wormhole.identify.sizes.${value}`),
    color: HALO_COLORS[value],
  })),
);

const joined = (names: string[]): string => names.join(' / ');
const nameOf = (view: WormholeView): string =>
  view.regions.length
    ? joined(view.regions.map(({ name }) => pickLocale(name, lang.value)))
    : view.classes.includes(THERA)
      ? joined([className(13), className(THERA), termName('drifter')])
      : className(view.classes[0]!);
/** 虫洞空间各等级的特征 */
const lookOf = (view: WormholeView): string =>
  view.regions.length ? '' : t(`wormhole.identify.look.c${view.classes[0]}`);

const all = computed(() => (skies.value ? viewsFor(state.value.to, skies.value) : []));
const known = computed(() => sizesByClass(data.value?.types ?? []));
const tonesOf = computed(
  () => new Map([...pictures.value].map(([sky, pixels]) => [sky, mainTones(pixels, VIEW_SIZE)])),
);
/** 只有已知空间要按颜色筛，别的最多三张 */
const tones = computed(() =>
  all.value.length > 3
    ? TONES.filter((tone) => all.value.some((view) => tonesOf.value.get(view.sky)?.has(tone))).map(
        (value) => ({ value, label: t(`wormhole.identify.tones.${value}`) }),
      )
    : [],
);
const rows = computed(() => {
  const { size, tone } = state.value;
  return all.value.filter(
    (view) =>
      (!size || view.classes.some((id) => known.value.get(id)?.has(size))) &&
      (!tone || tonesOf.value.get(view.sky)?.has(tone)),
  );
});
const selected = computed(
  () => rows.value.find((view) => view.sky === state.value.sky) ?? rows.value[0],
);
/** 没选大小时，用连着这里的虫洞最常见的一种颜色示意 */
const size = computed<HaloSize>(() => state.value.size ?? 'large');

/** 实时画面要从后端取客户端文件，没有后端时只有成品图 */
const canLive = computed(modelsAvailable);
const view = computed(() => (canLive.value && state.value.view) || 'picture');
const live = computed(() => view.value !== 'picture');
type Stage = HoleLook['mass'];
const mass = ref<Stage>(0);
const age = ref<Stage>(0);
keepOnBack('wormhole.identify.mass', mass);
keepOnBack('wormhole.identify.age', age);
const look = computed<HoleLook>(() => ({
  sky: selected.value!.sky,
  size: size.value,
  mass: mass.value,
  age: age.value,
  through: view.value === 'sky',
}));
const views = computed(() =>
  VIEWS.map((value) => ({ value, label: t(`wormhole.identify.views.${value}`) })),
);
const stages = (kind: 'masses' | 'ages') =>
  ([0, 1, 2] as const).map((value) => ({ value, label: t(`wormhole.identify.${kind}.${value}`) }));
const masses = computed(() => stages('masses'));
const ages = computed(() => stages('ages'));
const centered = (shape: HoleShape): ZoneShape => ({ x: 0, y: 0, ...shape });
const point = (x: number, y: number, shape: HoleShape) => {
  zone.value = zoneAt(centered(shape), x, y) ?? zone.value;
};

/** 只列同一个去向里的：信息窗口已经排除了别的 */
const similarTo = (view: WormholeView): WormholeView[] => {
  const skyList = lookalikes(view.sky);
  return all.value.filter(({ sky }) => skyList.includes(sky));
};
const similar = computed(() => (selected.value ? similarTo(selected.value) : []));
const SHOWN = 3;
const shortNames = (views: WormholeView[]): string => {
  const names = joined(views.slice(0, SHOWN).map(nameOf));
  return views.length > SHOWN ? `${names}…` : names;
};
</script>

<style scoped>
.wh-filters {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.identify {
  display: grid;
  grid-template-columns: minmax(280px, 400px) minmax(0, 1fr);
  gap: var(--s8);
  align-items: start;
}
.identify-side {
  position: sticky;
  top: 64px;
}
/* 铺满窗口时要能盖住右边的卡片和页头 */
.identify-side:has(.hole-stage.full) {
  position: static;
}
.identify-live,
.identify-picture {
  aspect-ratio: 1;
  border: 1px solid var(--line);
}
.identify-picture {
  background: #000;
}
.identify-modes {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  margin-top: var(--s4);
}
.identify-facts {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  margin-top: var(--s4);
}
.identify-name {
  display: flex;
  gap: var(--s3);
  align-items: center;
}
.identify-facts h2,
.identify-facts p,
.identify-count {
  margin: 0;
}
.identify-count {
  margin-bottom: var(--s4);
  font-size: var(--t-sm);
}
.zone-core {
  color: var(--accent);
}
.identify-similar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s4);
}
.identify-link {
  padding: 0;
  color: var(--accent);
  font: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}
.identify-sizes,
.identify-cards {
  margin: 0;
  padding: 0;
  list-style: none;
}
.identify-sizes button {
  display: flex;
  gap: var(--s4);
  align-items: center;
  width: 100%;
  padding: var(--s2) var(--s3);
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  background: none;
  border: 1px solid transparent;
  cursor: pointer;
}
.identify-sizes button:hover {
  background: var(--row-hover);
}
.identify-sizes button[aria-pressed='true'] {
  background: var(--accent-soft);
  border-color: var(--accent);
}
.identify-sizes i {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
}
.identify-sizes b {
  min-width: 4em;
}
.identify-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: var(--s5);
}
.identify-card {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  width: 100%;
  height: 100%;
  padding: var(--s4);
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  text-align: center;
  background: var(--panel-inset);
  border: 1px solid var(--line);
  cursor: pointer;
}
.identify-card:hover {
  background: var(--row-hover);
}
.identify-card[aria-pressed='true'] {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.identify-card span {
  font-size: var(--t-xs);
}
@media (width <= 800px) {
  .identify {
    grid-template-columns: minmax(0, 1fr);
  }
  .identify-side {
    position: static;
  }
  .identify-picture,
  .identify-live {
    max-width: 400px;
  }
}
</style>
