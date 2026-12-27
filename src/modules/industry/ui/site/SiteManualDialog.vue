<script setup lang="ts">
import { filterByName } from '@/shared/names/filterByName';
/**
 * 改装件和设施税：官方接口读不到，由用户手填一次，按角色和地点记住，制造、图纸类、反应都用这一份。
 * 列出这座建筑装得上的改装件：尺寸要一致，反应改装件只有精炼厂能装。
 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getStructureRigSlots } from '@/core/industry';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { DEFAULT_TAX_PERCENT, MAX_SITE_RIGS, reactionKind, siteKey, type ProductionSite } from '@/modules/industry/domain/site';
import { loadLabRigCatalog, loadManufacturingRigCatalog, type RigCatalogEntry } from '@/modules/industry/store/rigCatalog';
import { useReactionRigDefs } from '@/modules/industry/store/useReactionRigDefs';
import { useSiteStore } from '@/modules/industry/store/SiteStore';

const props = defineProps<{ show: boolean; site: ProductionSite; name: string }>();
const emit = defineEmits<{ 'update:show': [value: boolean] }>();
const i18n = useI18n();
const { nameOf } = useTypeNames();
const store = useSiteStore();

const tax = ref<number | null>(null);
const rigs = ref<number[]>([]);
const size = ref(0);
const calibrationMax = ref(0);
const manufacturing = ref<RigCatalogEntry[]>([]);
const lab = ref<RigCatalogEntry[]>([]);
const loading = ref(false);
const failed = ref(false);
const reactionDefs = useReactionRigDefs();
const SIZE_OF = { M: 2, L: 3 } as const;

watch(
  () => [props.show, siteKey(props.site)] as const,
  async ([show, key]) => {
    if (!show) return;
    const manual = store.manualOf(props.site);
    tax.value = manual.taxPercent ?? null;
    rigs.value = [...(manual.rigs ?? [])];
    loading.value = true;
    failed.value = false;
    try {
      const [slots, made, labs] = await Promise.all([
        props.site.typeId ? getStructureRigSlots(props.site.typeId) : { size: 0, calibration: 0 },
        loadManufacturingRigCatalog(),
        loadLabRigCatalog(),
      ]);
      if (key !== siteKey(props.site)) return;
      size.value = slots.size;
      calibrationMax.value = slots.calibration;
      manufacturing.value = [...made.values()];
      lab.value = [...labs.values()];
    } catch (error) {
      console.warn('Rig catalog failed:', (error as Error)?.message);
      failed.value = true;
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);

const rigOptions = computed(() => {
  const full = rigs.value.length >= MAX_SITE_RIGS;
  const group = (key: string, ids: number[]) => ({
    type: 'group' as const,
    key,
    label: i18n.t(`industry.site.rigGroup.${key}`),
    children: ids
      .map((id) => ({ value: id, label: nameOf(id), disabled: full && !rigs.value.includes(id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  });
  const fits = (entries: RigCatalogEntry[]) => entries.filter((rig) => rig.size === size.value).map((rig) => rig.typeID);
  const reaction = reactionKind(props.site.typeId) ? reactionDefs.value.filter((def) => SIZE_OF[def.size] === size.value).map((def) => def.typeID) : [];
  return [group('reaction', reaction), group('manufacturing', fits(manufacturing.value)), group('lab', fits(lab.value))].filter(
    (entry) => entry.children.length > 0,
  );
});
const calibration = computed(() => {
  const costs = new Map([...manufacturing.value, ...lab.value].map((rig) => [rig.typeID, rig.calibration]));
  // 有反应改装件时校准值不全，不显示合计
  return rigs.value.every((id) => costs.has(id)) ? rigs.value.reduce((sum, id) => sum + (costs.get(id) ?? 0), 0) : undefined;
});
const over = computed(() => calibration.value !== undefined && calibrationMax.value > 0 && calibration.value > calibrationMax.value);

const close = () => emit('update:show', false);
const save = () => {
  store.setManual(props.site, { taxPercent: tax.value ?? undefined, rigs: [...rigs.value] });
  close();
};
const clear = () => {
  store.setManual(props.site, {});
  close();
};
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    :title="i18n.t('industry.site.edit')"
    :style="{ width: 'min(560px, 94vw)' }"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <div class="smd">
      <strong>{{ name }}</strong>
      <p class="bp-note">{{ i18n.t('industry.site.manualNote') }}</p>
      <label class="bp-field">
        <span>{{ i18n.t('industry.site.rigsMax', { max: MAX_SITE_RIGS }) }}</span>
        <n-select
          v-model:value="rigs"
          :options="rigOptions"
          :loading="loading"
          multiple
          clearable
          filterable
          :filter="filterByName"
          :placeholder="i18n.t('industry.setup.rigsPlaceholder')"
        />
      </label>
      <p v-if="failed" class="bp-note bp-warn" role="alert">{{ i18n.t('industry.site.rigsFailed') }}</p>
      <p v-if="rigs.length > 0 && calibration !== undefined && calibrationMax > 0" class="bp-note" :class="{ 'bp-warn': over }">
        {{ i18n.t('industry.setup.calibration', { used: calibration, max: calibrationMax }) }}
        <template v-if="over"> · {{ i18n.t('industry.setup.calibrationOver') }}</template>
      </p>
      <label class="bp-field smd-tax">
        <span>{{ i18n.t('blueprint.setup.tax') }}</span>
        <n-input-number v-model:value="tax" :min="0" :max="100" :step="0.25" clearable :placeholder="i18n.t('industry.site.taxUnset', { tax: DEFAULT_TAX_PERCENT })" />
      </label>
      <div class="smd-actions">
        <n-button type="primary" @click="save">{{ i18n.t('industry.site.save') }}</n-button>
        <n-button quaternary @click="clear">{{ i18n.t('industry.site.clear') }}</n-button>
      </div>
    </div>
  </n-modal>
</template>

<style scoped>
.smd {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.smd-tax {
  max-width: 280px;
}

.smd-actions {
  display: flex;
  gap: var(--s2);
}
</style>
