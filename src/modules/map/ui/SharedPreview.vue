<template>
  <div class="shared" data-test="shared-preview">
    <h3>{{ $t('map.share.title') }}</h3>
    <p>{{ $t('map.share.intro') }}</p>
    <p v-if="changed" role="alert" data-test="shared-changed">{{ $t('map.share.changed') }}</p>
    <p v-if="avoided.length" role="alert" data-test="shared-avoided">
      {{ $t('map.share.avoided', { systems: avoided.map(nameOf).join(', ') }) }}
    </p>
    <p v-if="camped" role="alert" data-test="shared-camped">{{ $t('map.share.camped') }}</p>
    <n-space size="small">
      <n-button size="small" type="primary" data-test="import-route" @click="emit('accept')">{{
        $t('map.share.import')
      }}</n-button>
      <n-button size="small" data-test="dismiss-route" @click="emit('dismiss')">{{
        $t('map.share.dismiss')
      }}</n-button>
    </n-space>
    <BusyArea :busy="busy">
      <dl class="totals">
        <template v-if="ship">
          <dt>{{ $t('map.jump.ship') }}</dt>
          <dd><TypeLabel :type-id="ship.typeID" :name="shipName ?? String(ship.typeID)" /></dd>
        </template>
        <template v-if="totals.gates">
          <dt>{{ $t('map.route.gate') }}</dt>
          <dd class="num">{{ $t('map.route.jumps', { count: totals.gates }) }}</dd>
        </template>
        <template v-if="totals.hops">
          <dt>{{ $t('map.route.jump') }}</dt>
          <dd class="num">
            {{ $t('map.jump.hops', { count: totals.hops, ly: totals.lightYears.toFixed(2) }) }}
          </dd>
        </template>
        <template v-if="ship && time">
          <dt>{{ $t('map.route.total') }}</dt>
          <dd class="num" data-test="shared-time">{{ duration(time.total) }}</dd>
        </template>
      </dl>
      <ol>
        <li v-if="legs.length">
          <SystemLine
            :system="universe.systems.get(legs[0]!.from)"
            :universe="universe"
            strong
            @select="(id: number) => emit('select', id)"
          />
        </li>
        <li v-for="(leg, index) in legs" :key="index" :class="['leg', leg.kind]">
          <strong class="small">{{ $t(`map.route.${leg.kind}`) }}</strong>
          <div v-for="(id, at) in leg.systems.slice(1)" :key="`${at}-${id}`">
            <SystemLine
              :system="universe.systems.get(id)"
              :universe="universe"
              :strong="id === leg.to"
              @select="(target: number) => emit('select', target)"
            />
          </div>
        </li>
      </ol>
    </BusyArea>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Universe } from '@/shared/route/universe';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import SystemLine from './SystemLine.vue';
import { useDuration } from './useDuration';
import type { RoutePlanner } from './useRoutePlan';

/** 打开别人分享的路线：先看，点导入才换成自己的路线 */
const props = defineProps<{
  plan: RoutePlanner;
  universe: Universe;
  /** 链接里写的全部星系 */
  systems: readonly number[];
  /** 自己要避开的星系 */
  avoid: readonly number[];
  /** 经过自己要避开的堵门 */
  camped: boolean;
}>();
const emit = defineEmits<{ accept: []; dismiss: []; select: [id: number] }>();
const { legs, busy, totals, time, ship, shipName, path, failed } = props.plan;
const duration = useDuration();
const nameOf = (id: number) => props.universe.systems.get(id)?.name ?? String(id);
const avoided = computed(() => {
  const list = new Set(props.avoid);
  return [...new Set(props.systems.slice(1, -1))].filter((id) => list.has(id));
});
/** 星门或跳跃规则变了，照原样走不通 */
const changed = computed(
  () =>
    !busy.value &&
    legs.value.length > 0 &&
    (failed.value || path.value.systems.join() !== props.systems.join()),
);
</script>

<style scoped>
.shared {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.shared p,
.shared h3 {
  margin: 0;
}
.totals {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px var(--s3);
  margin: var(--s2) 0;
}
.totals dd {
  margin: 0;
  text-align: right;
}
ol {
  list-style: none;
  margin: 0;
  padding: 0;
}
.leg {
  margin: var(--s1) 0;
  padding-left: var(--s2);
  border-left: 3px solid #35e0ff;
}
/* 和图上的颜色一致 */
.leg.jump {
  border-left-color: #ff9f43;
}
.small {
  font-size: var(--t-sm);
}
</style>
