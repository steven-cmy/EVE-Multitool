<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/** 把精炼出来的东西记进囤货，生产计划会先用它 */
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSiteStore, useStockpileStore } from '@/modules/industry';
import { depositCosts, type InventoryResult } from '@/modules/reprocess/domain/inventory';
import SystemSelect from '@/shared/market/SystemSelect.vue';

const props = defineProps<{ inventory: InventoryResult }>();
const i18n = useI18n();
const stockpile = useStockpileStore();
const place = ref(useSiteStore().siteOf('engineering').systemId);
onMounted(() => void stockpile.load());

const lines = computed(() => depositCosts(props.inventory));
const state = ref<'ready' | 'saved' | 'failed'>('ready');
watch(lines, () => (state.value = 'ready'));
const save = async () => {
  state.value = (await stockpile.put(lines.value.map((line) => ({ ...line, place: place.value })))) ? 'saved' : 'failed';
};
</script>

<template>
  <div v-if="lines.length" class="refining-deposit">
    <span>{{ i18n.t('reprocess.deposit.to') }}</span>
    <SystemSelect v-model="place" :aria-label="i18n.t('reprocess.deposit.to')" />
    <n-button size="small" :disabled="state === 'saved'" @click="save">{{ i18n.t(state === 'saved' ? 'reprocess.deposit.saved' : 'reprocess.deposit.save') }}</n-button>
    <small v-if="state === 'failed'">{{ i18n.t('reprocess.deposit.failed') }}</small>
    <small v-else>
      {{ i18n.t('reprocess.deposit.noteShort') }}
      <HelpHint :label="$t('help.calc')">{{ i18n.t('reprocess.deposit.note') }}</HelpHint>
    </small>
  </div>
</template>

<style scoped>
.refining-deposit {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
  font-size: var(--t-sm);
}
.refining-deposit small {
  flex: 1 1 260px;
  color: var(--muted);
}
</style>
