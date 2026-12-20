<script setup lang="ts">
import { computed, ref } from 'vue';
import { NButton } from 'naive-ui';
import FitContent from '@/shared/ui/FitContent.vue';
import FitPopover from '@/shared/ui/FitPopover.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import { slotOfFlag } from '@/shared/fit/fit';
import type { FitCluster, FitClusters } from '../domain/fitClusters';
import { useFormat } from './useFormat';

/**
 * 常用配置列表。默认每行悬停或点按弹出装配；`inline` 时点一行在下面展开（本身已经在弹窗里时用）。
 */
const props = defineProps<{ fits: FitClusters; shipTypeID: number; inline?: boolean }>();

const TOP = 8;
const ICONS = 8;
const { number, date } = useFormat();
const all = ref(false);
const open = ref(props.fits.clusters.length === 1 ? 0 : -1);
const shown = computed(() => (all.value ? props.fits.clusters : props.fits.clusters.slice(0, TOP)));

/** 一行里放几个装备图标，好认出是哪套配置 */
const icons = (cluster: FitCluster): number[] => {
  const slots = ['high', 'mid', 'low'];
  const modules = (cluster.kill.fit ?? [])
    .filter((item) => slots.includes(slotOfFlag(item.flag) ?? '') && item.quantity === 1)
    .sort((a, b) => slots.indexOf(slotOfFlag(a.flag)!) - slots.indexOf(slotOfFlag(b.flag)!));
  return [...new Set(modules.map((item) => item.typeID))].slice(0, ICONS);
};
</script>

<template>
  <ol class="intel-list">
    <li v-for="(cluster, index) in shown" :key="cluster.kill.killmailID">
      <component
        :is="inline ? 'div' : FitPopover"
        v-bind="inline ? {} : { shipTypeID, items: cluster.kill.fit! }"
      >
        <button type="button" class="intel-fit-row" @click="open = open === index ? -1 : index">
          <span class="intel-fit-icons">
            <TypeImage v-for="id in icons(cluster)" :key="id" :typeid="id" class="intel-fit-icon" />
          </span>
          <span>{{ $t('intel.times', { count: number(cluster.count) }) }}</span>
          <small class="intel-muted">
            {{ $t('intel.lastSeen', { date: date(cluster.kill.time) }) }}
          </small>
        </button>
      </component>
      <FitContent
        v-if="inline && open === index"
        :ship-type-i-d="shipTypeID"
        :items="cluster.kill.fit!"
      />
    </li>
  </ol>
  <NButton v-if="!all && fits.clusters.length > TOP" size="small" text @click="all = true">
    {{ $t('intel.showAll', { count: number(fits.clusters.length) }) }}
  </NButton>
  <p v-if="fits.missing" class="intel-muted">
    {{ $t('intel.fitMissing', { count: number(fits.missing) }) }}
  </p>
</template>

<style scoped>
.intel-fit-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 2px 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.intel-fit-icons {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 2px;
}
.intel-fit-icon {
  width: 24px;
  height: 24px;
}
</style>
