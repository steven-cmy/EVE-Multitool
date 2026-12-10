<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { loadSdeLists, type SdeType } from '@/core/sde';
import { GAS_CLOUD_GROUP_ID, miningEntryLocation } from '@/modules/mining/domain/entry';
import { kindOfAsteroidGroup } from '@/modules/reprocess/domain/catalog';

/** 采矿标签：一键进入采矿工具（矿石 / 冰 / 月矿 / 气云页签，并定位到这个物品）。 */
const props = defineProps<{ type: SdeType }>();
const router = useRouter();

// 矿石 / 冰 / 月矿的分类以 SDE 清单索引为准，读到后重算
const listsLoaded = ref(false);
onMounted(async () => {
  await loadSdeLists();
  listsLoaded.value = true;
});
const kind = computed(() => {
  void listsLoaded.value;
  return props.type.groupID === GAS_CLOUD_GROUP_ID ? 'gas' : kindOfAsteroidGroup(props.type.groupID);
});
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
