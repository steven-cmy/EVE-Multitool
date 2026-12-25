<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import TabError from './TabError.vue';
import { getTypeDogma, getTypeMaterials, pickLocale, type SdeType, type SdeTypeMaterial } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { COMPRESSED_GAS_GROUP_ID, formatAmount, refineOutputs } from '@/modules/items/domain/refinedFrom';
import { formatQuantity } from '@/shared/price/format';
import { sendToRefining } from '@/shared/refining/queue';
import { reprocessingSkillOf } from '@/shared/refining/yield';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';

/** 精炼产出：本物品一份能精炼出什么 */
const props = defineProps<{ type: SdeType }>();

const { locale } = useI18n();
const router = useRouter();
const langStore = useLanguageStore();
const { nameOf } = useTypeNames();

const record = shallowRef<SdeTypeMaterial>();
/** 没有专门精炼技能的按碎铁处理算，产率上限低 */
const scrap = ref(false);
const loading = ref(true);
const error = ref<string>();

const load = async () => {
  const typeID = props.type.typeID;
  loading.value = true;
  error.value = undefined;
  record.value = undefined;
  try {
    const [materials, dogma] = await Promise.all([getTypeMaterials(typeID), getTypeDogma(typeID)]);
    if (props.type.typeID !== typeID) return;
    record.value = materials;
    scrap.value = reprocessingSkillOf(dogma?.dogmaAttributes) === undefined;
  } catch (err) {
    if (props.type.typeID === typeID) error.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (props.type.typeID === typeID) loading.value = false;
  }
};

watch(() => props.type.typeID, load, { immediate: true });

const result = computed(() => refineOutputs(record.value));
const random = computed(() => result.value.outputs.some((entry) => entry.quantityMax !== undefined));
const portion = computed(() => props.type.portionSize || 1);
const isGas = computed(() => props.type.groupID === COMPRESSED_GAS_GROUP_ID);
const name = computed(() => pickLocale(props.type.name, langStore.getShortLocale() ?? 'en'));

/** 精炼页算不了解压和随机产物 */
const canOpen = computed(() => !isGas.value && !random.value && router.hasRoute('reprocess'));
const open = () => {
  sendToRefining([{ name: name.value, quantity: portion.value }]);
  void router.push({ name: 'reprocess' });
};
</script>

<template>
  <n-spin v-if="loading" size="small" />
  <TabError v-else-if="error" :message="error" @retry="load" />
  <n-empty v-else-if="result.outputs.length === 0" :description="$t('types.empty')" />
  <div v-else class="refines">
    <p class="refines-note">
      <template v-if="portion > 1">
        {{ $t('types.refines.portion', { count: formatQuantity(portion, locale) }) }}
      </template>
      {{ $t('types.refined.note') }}
      <template v-if="isGas">{{ $t('types.refines.gas') }}</template>
      <template v-else-if="scrap">{{ $t('types.refines.scrap') }}</template>
      <template v-if="random">{{ $t('types.refined.random') }}</template>
      <template v-if="result.oneOfMany">{{ $t('types.refined.oneOf', { name }) }}</template>
    </p>
    <n-table size="small" :single-line="false" class="refines-table">
      <thead>
        <tr>
          <th>{{ $t('types.refines.item') }}</th>
          <th class="refines-number">{{ $t(portion > 1 ? 'types.refined.amount' : 'types.refines.each') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="entry in result.outputs" :key="entry.typeID">
          <td><TypeLabel :type-id="entry.typeID" :name="nameOf(entry.typeID)" /></td>
          <td class="refines-number num">{{ formatAmount(entry, locale) }}</td>
        </tr>
      </tbody>
    </n-table>
    <div v-if="canOpen">
      <n-button size="small" @click="open">{{ $t('types.refines.open') }}</n-button>
    </div>
  </div>
</template>

<style scoped>
.refines {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}

.refines-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.refines-table {
  max-width: 36rem;
}

.refines-number {
  text-align: right;
  white-space: nowrap;
}
</style>
