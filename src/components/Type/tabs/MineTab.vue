<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { SdeType } from '@/api/sde';
import { GAS_CLOUD_GROUP_ID, miningEntryLocation } from '@/tools/mining/entry';
import { kindOfAsteroidGroup } from '@/tools/reprocess/catalog';

/** 采矿标签：一键进入采矿工具（矿石 / 冰 / 月矿 / 气云页签，并定位到这个物品）。 */
const props = defineProps<{ type: SdeType }>();
const router = useRouter();

const kind = computed(() =>
  props.type.groupID === GAS_CLOUD_GROUP_ID ? 'gas' : kindOfAsteroidGroup(props.type.groupID),
);
const open = () => {
  void router.push(miningEntryLocation(kind.value, props.type.typeID));
};
</script>

<template>
  <div class="mine-tab">
    <p>{{ $t('mining.entry.text', { kind: $t(`mining.entry.${kind}`) }) }}</p>
    <n-button type="primary" size="small" @click="open">{{ $t('mining.entry.open') }}</n-button>
  </div>
</template>

<style scoped>
.mine-tab {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  align-items: flex-start;
}
</style>
