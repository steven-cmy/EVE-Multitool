<template>
  <div class="body-panel">
    <div class="head">
      <BodyImage v-if="body.typeID" :type-id="body.typeID" :name="body.typeName" />
      <!-- 实体的 ID 写成和物品页 typeID 一样的角标 -->
      <h2>{{ body.name }}<TypeIdTag show-id :type-id="body.id" published /></h2>
    </div>
    <p class="muted">
      {{ $t(`map.local.kind.${body.kind}`) }}
      <template v-if="body.typeID">
        · <TypeLabel :type-id="body.typeID" :name="body.typeName" :icon="false"
      /></template>
    </p>
    <dl>
      <template v-for="[label, value] in rows" :key="label">
        <dt>{{ label }}</dt>
        <dd class="num">{{ value }}</dd>
      </template>
    </dl>
    <BodyPreviewBox v-if="previewOf" :name="body.name" :look="previewOf" />
    <ShowButton v-if="show" :kind="show.kind" :state="show.state" @press="emit('press')" />
    <div>
      <n-button size="tiny" @click="emit('reference', isReference ? undefined : body.id)">{{
        $t(isReference ? 'map.local.clearReference' : 'map.local.setReference')
      }}</n-button>
    </div>

    <template v-if="body.destination">
      <h3>{{ $t('map.local.destination') }}</h3>
      <p class="line">
        <router-link :to="insideOf(body.destination.systemID, body.destination.gateID)">{{
          $t('map.local.enter', { name: body.destination.name })
        }}</router-link>
        <SecurityTag :security="body.destination.security" />
      </p>
      <router-link :to="starMapOf(body.destination.systemID, true)">{{
        $t('map.local.showOnMap')
      }}</router-link>
      <SendWaypoints :targets="[body.destination.systemID]" single />
    </template>

    <template v-if="body.station">
      <SendWaypoints :targets="[body.id]" single />
      <template v-if="body.station.services.length">
        <h3>{{ $t('map.local.services') }}</h3>
        <ul class="tags">
          <li v-for="service in body.station.services" :key="service">{{ service }}</li>
        </ul>
      </template>
      <StationAgents :station-id="body.id" />
    </template>

    <template v-if="body.kind === 'planet'">
      <h3>{{ $t('map.local.resources') }}</h3>
      <p v-if="!planetKey" class="muted">{{ $t('map.local.noColony') }}</p>
      <template v-else>
        <ul class="resources">
          <li v-for="id in PLANET_P0[planetKey]" :key="id">
            <TypeLabel :type-id="id" :name="resourceNames.get(id) ?? String(id)" />
          </li>
        </ul>
        <router-link :to="{ name: 'pi', query: { tab: 'planet', system: systemId } }">{{
          $t('map.planets.openPi')
        }}</router-link>
      </template>
    </template>

    <OreStats v-if="body.kind === 'belt'" kind="belt" :id="body.id" :lang="lang" />

    <template v-if="children.length">
      <h3>{{ $t('map.local.around') }}</h3>
      <ul class="children">
        <li v-for="child in children" :key="child.id">
          <button type="button" @click="emit('select', child.id)">{{ child.name }}</button>
        </li>
      </ul>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { pickLocale } from '@/core/sde/locale';
import { getType } from '@/core/sde/queries';
import { StationAgents } from '@/modules/agents';
import { BodyPreviewBox, ShowButton, type ShowKind, type ShowState } from '@/modules/items';
import { PLANET_P0, planetKeyOfTypeID } from '@/modules/pi';
import TypeIdTag from '@/shared/type/TypeIdTag.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { distance, formatDistance } from '@/shared/orbit/camera';
import type { SystemBody } from '../domain/systemBodies';
import BodyImage from './BodyImage.vue';
import OreStats from './OreStats.vue';
import SecurityTag from './SecurityTag.vue';
import SendWaypoints from './SendWaypoints.vue';
import { insideOf, starMapOf } from './starMapLink';

const props = defineProps<{
  body: SystemBody;
  bodies: ReadonlyMap<number, SystemBody>;
  reference?: SystemBody;
  isReference: boolean;
  systemId: number;
  lang: string;
  /** 按按钮放的特效，放到哪一步 */
  show?: { kind: ShowKind; state?: ShowState };
}>();
const emit = defineEmits<{
  select: [id: number];
  reference: [id: number | undefined];
  press: [];
}>();
const { t, locale } = useI18n();

const planetKey = computed(() =>
  props.body.kind === 'planet' ? planetKeyOfTypeID(props.body.typeID) : undefined,
);
const children = computed(() =>
  props.body.kind !== 'star'
    ? [...props.bodies.values()].filter((other) => other.parentID === props.body.id)
    : [],
);

/** 有精细预览的：恒星、虫洞效应、行星和卫星 */
const previewOf = computed(() => {
  const { body } = props;
  if (!body.look) return undefined;
  const { recipe, pattern, second, populated } = body.look;
  if (body.kind !== 'planet' && body.kind !== 'moon') return { recipe };
  const star = [...props.bodies.values()].find(({ kind }) => kind === 'star')?.look?.recipe;
  return { recipe, heights: [pattern, second], star, populated, seed: body.id };
});

const resourceNames = shallowRef(new Map<number, string>());
watch(
  [planetKey, () => props.lang],
  async ([key, lang]) => {
    if (!key) return;
    const rows = await Promise.all(
      PLANET_P0[key].map(async (id) => {
        const type = await getType(id).catch(() => undefined);
        return [id, pickLocale(type?.name, lang)] as const;
      }),
    );
    resourceNames.value = new Map(rows.filter(([, name]) => name));
  },
  { immediate: true },
);

const number = (value: number, digits = 2) =>
  value.toLocaleString(locale.value, { maximumFractionDigits: digits });
const unit = (value: number, name: string, digits = 1) =>
  value.toLocaleString(locale.value, {
    style: 'unit',
    unit: name,
    unitDisplay: 'long',
    maximumFractionDigits: digits,
  });
/** SDE 的周期单位是秒 */
const period = (seconds: number) =>
  seconds >= 2 * 86_400 ? unit(seconds / 86_400, 'day') : unit(seconds / 3_600, 'hour');
const age = (seconds: number) =>
  (seconds / 31_557_600).toLocaleString(locale.value, {
    style: 'unit',
    unit: 'year',
    unitDisplay: 'long',
    notation: 'compact',
    maximumFractionDigits: 1,
  });

/** SDE 没有的数据不出现 */
const rows = computed<[string, string][]>(() => {
  const { body, reference } = props;
  const out: [string, string][] = [];
  const put = (key: string, value: number | undefined, format: (v: number) => string) => {
    if (value) out.push([t(`map.local.row.${key}`), format(value)]);
  };
  const far = (meters: number) => formatDistance(meters, locale.value);
  if (body.effect) out.push([t('map.local.row.effect'), body.effect]);
  if (body.kind !== 'star') {
    put('toStar', distance(body.position, [0, 0, 0]), far);
  }
  if (reference && reference.id !== body.id && reference.kind !== 'star') {
    out.push([
      t('map.local.row.toReference', { name: reference.name }),
      far(distance(body.position, reference.position)),
    ]);
  }
  const parent = props.bodies.get(body.parentID ?? 0);
  if (parent && parent.kind !== 'star') {
    out.push([
      t('map.local.row.toParent', { name: parent.name }),
      far(distance(body.position, parent.position)),
    ]);
  }
  if (body.kind !== 'belt') put('radius', body.radius, far);
  if (body.star) {
    if (body.star.spectralClass) {
      out.push([t('map.local.row.spectralClass'), body.star.spectralClass]);
    }
    put('temperature', body.star.temperature, (v) => `${number(v, 0)} K`);
    put('luminosity', body.star.luminosity, (v) => `${number(v, 3)} L☉`);
    put('age', body.star.age, age);
  }
  if (body.statistics && body.kind !== 'belt') {
    const s = body.statistics;
    put('temperature', s.temperature, (v) => `${number(v, 0)} K`);
    put('gravity', s.surfaceGravity, (v) => `${number(v)} m/s²`);
    put('density', s.density, (v) => `${number(v, 0)} kg/m³`);
    put('escapeVelocity', s.escapeVelocity, (v) => `${number(v / 1000)} km/s`);
    put('orbitPeriod', s.orbitPeriod, period);
    put('rotation', s.rotationRate, period);
  }
  if (body.station) {
    if (body.station.owner) out.push([t('map.local.row.owner'), body.station.owner]);
    put('efficiency', body.station.efficiency, (v) => `${number(v * 100, 1)}%`);
    put('take', body.station.take, (v) => `${number(v * 100, 1)}%`);
  }
  return out;
});
</script>

<style scoped>
.body-panel {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.head {
  display: flex;
  gap: var(--s3);
  align-items: center;
}
.head h2 {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}
.body-panel p {
  margin: 0;
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--s1) var(--s4);
  margin: 0;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
}
.line {
  display: flex;
  gap: var(--s2);
  align-items: center;
}
.tags,
.resources,
.children {
  list-style: none;
  padding: 0;
  margin: 0;
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.tags li {
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 1px 6px;
  font-size: var(--t-sm);
}
.children button {
  background: none;
  border: 0;
  padding: 2px 0;
  color: inherit;
  cursor: pointer;
  text-align: left;
}
.children button:hover {
  text-decoration: underline;
}
.muted {
  color: var(--muted);
}
</style>
