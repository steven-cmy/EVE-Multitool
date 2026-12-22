<template>
  <section>
    <h3>{{ $t('wormhole.activity.title') }}</h3>
    <p v-if="failed" role="alert" class="muted">
      {{ $t('wormhole.activity.failed') }}
      <n-button size="tiny" @click="load">{{ $t('wormhole.retry') }}</n-button>
    </p>
    <n-skeleton v-else-if="!stats" text :repeat="4" />
    <template v-else>
      <p v-if="!grid" class="muted">{{ $t('wormhole.activity.none') }}</p>
      <template v-else>
        <div
          class="wh-scroll"
          tabindex="0"
          role="region"
          :aria-label="$t('wormhole.activity.title')"
        >
          <table class="wh-heat">
            <thead>
              <tr>
                <td></td>
                <th v-for="hour in 24" :key="hour" scope="col">{{ hour - 1 }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(hours, day) in grid" :key="day">
                <th scope="row">{{ dayName(day) }}</th>
                <td
                  v-for="(kills, hour) in hours"
                  :key="hour"
                  :class="{ now: day === nowDay && hour === nowHour }"
                  :style="{ '--heat': `${Math.round((kills / max) * 100)}%` }"
                >
                  {{ kills || '' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="muted wh-hint">{{ $t('wormhole.activity.note') }}</p>
      </template>
      <template v-for="list in tops" :key="list.kind">
        <h4>{{ $t(`wormhole.activity.${list.kind}`) }}</h4>
        <ul>
          <li v-for="row in list.values" :key="row.id">
            <router-link :to="{ name: `intel-${list.kind}`, params: { id: row.id } }">{{
              row.name
            }}</router-link>
            <span class="num muted">{{ row.kills }}</span>
          </li>
        </ul>
      </template>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { zkillClient, type ZkillStats } from '@/core/capabilities/kills';
import { activityGrid } from '../domain/activity';

const props = defineProps<{ systemId: number }>();
const { locale } = useI18n();

const TOP_SHOWN = 5;

const stats = shallowRef<ZkillStats>();
const failed = ref(false);
const load = async () => {
  failed.value = false;
  try {
    stats.value = await zkillClient.getStats('solarSystemID', props.systemId);
  } catch {
    failed.value = true;
  }
};
onMounted(load);

const grid = computed(() => activityGrid(stats.value?.activity));
const max = computed(() => Math.max(1, ...(grid.value ?? []).flat()));
const tops = computed(() =>
  (['corporation', 'alliance'] as const).flatMap((kind) => {
    const values = stats.value?.topLists?.find((list) => list.type === kind)?.values ?? [];
    return values.length ? [{ kind, values: values.slice(0, TOP_SHOWN) }] : [];
  }),
);

const now = new Date();
const nowDay = now.getUTCDay();
const nowHour = now.getUTCHours();
/** 2023-01-01 是周日 */
const dayName = (day: number) =>
  new Intl.DateTimeFormat(locale.value, { weekday: 'short', timeZone: 'UTC' }).format(
    Date.UTC(2023, 0, 1 + day),
  );
</script>

<style scoped>
h3,
h4,
p {
  margin: 0;
}
h3 {
  font-size: var(--t-base);
}
h4 {
  font-size: var(--t-md);
  color: var(--muted);
}
.wh-hint {
  font-size: var(--t-sm);
}
.wh-scroll {
  overflow-x: auto;
}
.wh-heat {
  border-collapse: collapse;
  font-size: var(--t-xs);
  text-align: center;
}
.wh-heat th {
  color: var(--muted);
  font-weight: 400;
  white-space: nowrap;
}
.wh-heat tbody td {
  min-width: 17px;
  height: 20px;
  background: color-mix(in srgb, var(--accent-dim) var(--heat), var(--panel-inset));
  border: 1px solid var(--line-soft);
}
.wh-heat tbody td.now {
  outline: 1px solid var(--warn);
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  justify-content: space-between;
  gap: var(--s4);
  max-width: 420px;
}
</style>
