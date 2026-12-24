<template>
  <div class="plan">
    <n-select
      v-model:value="shipID"
      size="small"
      filterable
      :options="shipOptions"
      :filter="shipFilter"
      :placeholder="$t('map.jump.ship')"
      :aria-label="$t('map.jump.ship')"
    />
    <label class="field">
      <span class="muted">{{ $t('map.jump.skill') }}</span>
      <n-input-number v-model:value="calibration" size="small" :min="0" :max="5" />
    </label>
    <label class="field">
      <span class="muted">{{ $t('map.jump.conservation') }}</span>
      <n-input-number v-model:value="conservation" size="small" :min="0" :max="5" />
    </label>
    <label v-if="isFreighter" class="field">
      <span class="muted">{{ $t('map.jump.freighters') }}</span>
      <n-input-number v-model:value="freighters" size="small" :min="0" :max="5" />
    </label>
    <p v-if="range" class="num">
      {{ $t('map.jump.range', { ly: range.toFixed(2) }) }}
    </p>
    <slot name="stops" />
    <label class="field">
      <span class="muted">{{ $t('map.place.filter') }}</span>
      <n-select
        v-model:value="filter"
        size="small"
        :options="filterOptions"
        data-test="place-filter"
      />
    </label>
    <p v-if="!range" class="muted">{{ $t('map.jump.pickShip') }}</p>
    <p v-else-if="inRange.length" class="muted">
      {{ $t('map.jump.inRange', { count: inRange.length }) }}
    </p>
    <p class="muted">{{ $t('map.jump.rule') }}</p>

    <BusyArea v-if="route" :busy="busy">
      <p v-if="route.failed" role="alert">
        {{
          $t('map.plan.noRoute', {
            from: nameOf(route.failed[0]),
            to: nameOf(route.failed[1]),
          })
        }}
      </p>
      <template v-else>
        <p>
          {{
            $t('map.jump.hops', {
              count: totals.hops,
              ly: totals.lightYears.toFixed(2),
            })
          }}
        </p>
        <dl v-if="ship && totals.hops" class="totals">
          <dt>
            <TypeLabel :type-id="ship.fuelTypeID" :name="ship.fuelName" />
          </dt>
          <dd class="num" data-test="jump-fuel">{{ quantity(totals.fuel) }}</dd>
          <dt>{{ $t('map.jump.wait') }}</dt>
          <dd class="num">{{ duration(totals.wait) }}</dd>
          <dt>{{ $t('map.jump.fatigue') }}</dt>
          <dd class="num">{{ duration(totals.fatigue) }}</dd>
        </dl>
        <p class="muted small">{{ $t('map.jump.assume') }}</p>
      </template>
      <n-space size="small">
        <n-button
          v-if="canHandBack && !route.failed"
          size="small"
          type="primary"
          @click="emit('handBack')"
          >{{ $t('map.plan.handBack') }}</n-button
        >
        <n-button v-if="isPicked" size="small" @click="resetPicks">{{
          $t('map.jump.resetPicks')
        }}</n-button>
      </n-space>

      <ol class="hops">
        <li v-for="(row, index) in rows" :key="`${index}-${row.system.id}`">
          <div class="line">
            <span class="num muted">{{ index }}</span>
            <SecurityTag :security="row.system.security" />
            <button type="button" class="link" @click="emit('select', row.system.id)">
              {{ row.system.name }}
            </button>
            <span class="muted region">{{ universe.regions.get(row.system.regionID) }}</span>
            <n-button
              v-if="row.middle"
              size="tiny"
              :type="open === index ? 'primary' : 'default'"
              :aria-expanded="open === index"
              data-test="swap-hop"
              @click="toggle(index)"
              >{{ $t('map.jump.swap') }}</n-button
            >
          </div>
          <div v-if="index" class="line sub">
            <span class="num muted">{{ $t('map.jump.ly', { ly: row.distance!.toFixed(2) }) }}</span>
            <span v-if="row.fuel" class="num muted">{{
              $t('map.jump.hopFuel', { count: quantity(row.fuel) })
            }}</span>
            <PlaceTags
              :places="places.placesIn(row.system.id)"
              :loading="places.isLoading(row.system.id)"
            />
          </div>
          <div v-if="open === index" class="alternatives" data-test="alternatives">
            <p class="muted small">
              {{
                $t('map.jump.alternatives', {
                  shown: matching.length,
                  count: alternatives.length,
                })
              }}
            </p>
            <template v-if="places.authorized.value">
              <p class="muted small">
                {{
                  $t('map.place.searched', {
                    done: searched,
                    count: alternatives.length,
                  })
                }}
                <n-button
                  v-if="searched < alternatives.length"
                  size="tiny"
                  :loading="searching"
                  data-test="search-more"
                  @click="searchMore"
                  >{{ $t('map.place.searchMore', { count: nextBatch }) }}</n-button
                >
              </p>
            </template>
            <ul>
              <li v-for="other in matching.slice(0, limit)" :key="other.system.id">
                <button
                  type="button"
                  class="choice"
                  @click="choose(other.system.id)"
                >
                  <SecurityTag :security="other.system.security" />
                  <strong>{{ other.system.name }}</strong>
                  <span class="muted">{{ universe.regions.get(other.system.regionID) }}</span>
                  <span class="num muted legs">{{
                    $t('map.jump.legs', {
                      before: other.before.toFixed(2),
                      after: other.after.toFixed(2),
                    })
                  }}</span>
                </button>
                <span class="line sub">
                  <span v-if="kills" class="muted small">{{
                    $t('map.jump.kills', { count: killsIn(other.system.id) })
                  }}</span>
                  <PlaceTags
                    :places="places.placesIn(other.system.id)"
                    :loading="places.isLoading(other.system.id)"
                  />
                </span>
              </li>
            </ul>
            <n-button v-if="matching.length > limit" size="tiny" @click="limit += PAGE">{{
              $t('map.jump.more')
            }}</n-button>
          </div>
        </li>
      </ol>
    </BusyArea>

    <template v-if="range">
      <p v-if="!universe.stations" role="alert">{{ $t('map.place.noStations') }}</p>
      <p v-if="places.publicState.value === 'failed'" role="alert">
        {{ $t('map.place.publicFailed') }}
        <n-button size="tiny" @click="places.loadPublic">{{ $t('map.retry') }}</n-button>
      </p>
      <p v-if="places.error.value" role="alert">
        {{
          $t(`map.mine.error.${places.error.value}`, {
            name: places.character.value?.name,
            seconds: '—',
          })
        }}
      </p>
      <p class="muted small">{{ $t('map.place.note') }}</p>
      <template v-if="!places.authorized.value">
        <p class="muted small">{{ $t('map.place.login') }}</p>
        <SSOLogin
          :scope="places.wantedScopes.value"
          :character="places.character.value?.id"
          size="small"
        />
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatQuantity } from '@/shared/price/format';
import type { Universe } from '@/shared/route/universe';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import type { SystemKills } from '../domain/activity';
import { PLACE_FILTERS } from '../domain/docking';
import PlaceTags from './PlaceTags.vue';
import SecurityTag from './SecurityTag.vue';
import type { JumpPlan } from './useJumpPlan';

const props = defineProps<{
  plan: JumpPlan;
  universe: Universe;
  canHandBack: boolean;
  /** 近 1 小时击杀；没取到时不显示 */
  kills?: ReadonlyMap<number, SystemKills>;
}>();
const emit = defineEmits<{ select: [id: number]; handBack: [] }>();
const i18n = useI18n();
// 整个页面只有一份计划，拆开后模板里能直接双向绑定
const {
  shipID,
  shipOptions,
  shipFilter,
  calibration,
  conservation,
  isFreighter,
  freighters,
  range,
  filter,
  inRange,
  route,
  busy,
  totals,
  ship,
  isPicked,
  resetPicks,
  rows,
  open,
  matching,
  alternatives,
  choose,
  places,
} = props.plan;

/** 一次多显示、多查几个星系；每查一个星系至少一次 ESI 请求 */
const PAGE = 30;
const limit = ref(PAGE);
const filterOptions = computed(() =>
  PLACE_FILTERS.map((value) => ({ value, label: i18n.t(`map.place.filters.${value}`) })),
);
const nameOf = (id: number) => props.universe.systems.get(id)?.name ?? String(id);
const quantity = (value: number) => formatQuantity(value, i18n.locale.value);
const killsIn = (id: number) => {
  const row = props.kills?.get(id);
  return row ? row.ships + row.pods : 0;
};
const duration = (minutes: number) => {
  const total = Math.round(minutes);
  return i18n.t('map.jump.duration', { hours: Math.floor(total / 60), minutes: total % 60 });
};

const toggle = (index: number) => {
  open.value = open.value === index ? undefined : index;
};
const unsearched = computed(() =>
  alternatives.value.filter((row) => !places.isLoaded(row.system.id)),
);
const searched = computed(() => alternatives.value.length - unsearched.value.length);
const searching = computed(() => unsearched.value.some((row) => places.isLoading(row.system.id)));
const nextBatch = computed(() => Math.min(PAGE, unsearched.value.length));
const searchMore = () =>
  places.loadOwn(unsearched.value.slice(0, PAGE).map((row) => row.system.id));
// 打开一站的列表时先查最近的一批
watch(
  () => open.value,
  (index) => {
    limit.value = PAGE;
    if (index) void searchMore();
  },
);
</script>

<style scoped>
.plan {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.plan p {
  margin: 0;
}
.field {
  display: flex;
  gap: var(--s2);
  align-items: center;
  justify-content: space-between;
}
.field > :last-child {
  width: 170px;
  flex: none;
}
.totals {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px var(--s3);
  margin: var(--s1) 0;
}
.totals dd {
  margin: 0;
  text-align: right;
}
ol,
ul {
  list-style: none;
  padding: 0;
  margin: 0;
}
.hops > li {
  padding: var(--s1) 0;
  border-top: 1px solid var(--border);
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  align-items: center;
}
.line .region {
  flex: 1;
}
.sub {
  padding-left: var(--s4);
}
.link,
.choice {
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
  padding: 0;
  text-align: left;
}
.link {
  font-weight: 600;
}
.alternatives {
  margin: var(--s2) 0;
  padding: var(--s2);
  max-height: 340px;
  overflow-y: auto;
  background: var(--panel-2);
  border-radius: 4px;
}
.alternatives li {
  padding: 4px 0;
}
.choice {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  align-items: center;
  width: 100%;
  padding: 2px 4px;
  border-radius: 4px;
}
.choice:hover,
.choice:focus-visible {
  background: var(--panel);
}
.legs {
  margin-left: auto;
}
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
