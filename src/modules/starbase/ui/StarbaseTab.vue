<template>
  <TabError v-if="error" :message="error" @retry="load" />
  <n-spin v-else-if="!data" size="small" />
  <div v-else-if="tower || structure" class="sb-tab">
    <dl>
      <dt>{{ $t('starbase.load.cpu') }}</dt>
      <dd class="num">{{ number((tower ?? structure)!.cpu) }} tf</dd>
      <dt>{{ $t('starbase.load.power') }}</dt>
      <dd class="num">{{ number((tower ?? structure)!.power) }} MW</dd>
      <template v-if="tower">
        <dt>{{ $t('starbase.fuel.perHour') }}</dt>
        <dd>
          <TypeLabel :type-id="tower.fuel.typeID" :name="nameOf(tower.fuel.typeID)" />
          <span class="num"> × {{ tower.fuel.perHour }}</span>
        </dd>
        <dt>{{ $t('starbase.strontium.perHour') }}</dt>
        <dd>
          <TypeLabel :type-id="tower.strontium.typeID" :name="nameOf(tower.strontium.typeID)" />
          <span class="num"> × {{ tower.strontium.perHour }}</span>
        </dd>
      </template>
    </dl>
    <n-button type="primary" size="small" @click="open">{{
      $t(tower ? 'starbase.openTool' : 'starbase.addTool')
    }}</n-button>
  </div>
  <p v-else class="empty-note">{{ $t('starbase.missing') }}</p>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { SdeType } from '@/core/sde';
import { TabError } from '@/modules/items';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { addRow, planQuery } from '../domain/plan';
import { readSavedPlan, savePlan } from '../domain/saved';
import { useStarbase } from './useStarbase';

/** 物品详情页的母星标签：控制塔换成当前配置的塔，其他建筑加进当前配置 */
const props = defineProps<{ type: SdeType }>();
const router = useRouter();
const { data, error, load, number } = useStarbase();
const { nameOf } = useTypeNames();

const tower = computed(() => data.value?.towerByID.get(props.type.typeID));
const structure = computed(() => data.value?.structureByID.get(props.type.typeID));

const open = () => {
  const saved = readSavedPlan();
  const typeID = props.type.typeID;
  const plan = tower.value
    ? { ...saved, tower: typeID, fuel: undefined, strontium: undefined }
    : { ...saved, rows: addRow(saved.rows, typeID) };
  savePlan(plan);
  void router.push({ name: 'starbase', query: planQuery(plan) });
};
</script>

<style scoped>
.sb-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s6);
}
.sb-tab dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--s2) var(--s6);
  margin: 0;
}
.sb-tab dt {
  color: var(--muted);
}
.sb-tab dd {
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin: 0;
}
</style>
