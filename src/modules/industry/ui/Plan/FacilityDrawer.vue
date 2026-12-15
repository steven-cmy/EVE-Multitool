<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { searchSystems, systemRowName } from '@/core/industry';
import { loadManufacturingRigCatalog, structureRigSize, type RigCatalogEntry } from '@/modules/industry/store/rigCatalog';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { FACILITY_TAX_NPC_DEFAULT, type StructureKind } from '@/modules/industry/domain/constants';
import { MAX_REACTION_RIGS } from '@/modules/industry/domain/jobs/reaction/reaction';
import { useReactionRigDefs } from '@/modules/industry/store/useReactionRigDefs';
import { MAX_MANUFACTURING_RIGS } from '@/modules/industry/domain/rigs';
import type { Activity, FacilityProfile, FacilityStructure } from '@/modules/industry/domain/plan/types';

const props = defineProps<{ show: boolean; nameOf: (typeID: number) => string; systemName: (systemID: number) => string }>();
const emit = defineEmits<{ 'update:show': [value: boolean] }>();
const i18n = useI18n();
const profiles = useProfileStore();
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');

const STRUCTURES: FacilityStructure[] = ['npc', 'raitaru', 'azbel', 'sotiyo', 'athanor', 'tatara'];
const PROTECTED_IDS = new Set(['default-facility', 'plan-reaction-default']);
const selectedId = ref<string>(profiles.facilities[0]?.id ?? '');
const draft = reactive<FacilityProfile>({ id: '', name: '', structure: 'npc', systemID: 30000142, rigs: [], taxByActivity: {} });

const load = (id: string) => {
  const found = profiles.facilities.find((entry) => entry.id === id);
  if (!found) return;
  Object.assign(draft, JSON.parse(JSON.stringify(found)) as FacilityProfile);
};
watch(
  () => [props.show, selectedId.value] as const,
  ([show]) => show && load(selectedId.value),
  { immediate: true },
);

const isReaction = computed(() => draft.structure === 'athanor' || draft.structure === 'tatara');
const taxActivities = computed<Activity[]>(() => (isReaction.value ? ['reaction'] : ['manufacturing', 'invention', 'copying']));
const taxPercent = (activity: Activity) => (draft.taxByActivity[activity] ?? FACILITY_TAX_NPC_DEFAULT) * 100;
const setTax = (activity: Activity, value: number | null) => {
  draft.taxByActivity = { ...draft.taxByActivity, [activity]: Math.max(0, (value ?? 0) / 100) };
};

// ---- 星系搜索 ----
const systemQuery = ref('');
const systemOptions = ref<{ label: string; value: number }[]>([]);
let searchToken = 0;
const onSystemSearch = async (query: string) => {
  systemQuery.value = query;
  const mine = ++searchToken;
  const rows = query.trim() ? await searchSystems(query, 12).catch(() => []) : [];
  if (mine === searchToken) systemOptions.value = rows.map((row) => ({ value: row[0], label: systemRowName(row, lang.value) }));
};
const systemSelectOptions = computed(() => {
  const own = { value: draft.systemID, label: props.systemName(draft.systemID) || String(draft.systemID) };
  return [own, ...systemOptions.value.filter((option) => option.value !== draft.systemID)];
});

// ---- 改装件 ----
const catalog = ref<Map<number, RigCatalogEntry>>(new Map());
const rigSize = ref(0);
const rigError = ref(false);
watch(
  () => [props.show, draft.structure] as const,
  async ([show, structure]) => {
    if (!show || structure === 'athanor' || structure === 'tatara' || structure === 'npc') return;
    const [entries, size] = await Promise.all([
      loadManufacturingRigCatalog().catch(() => {
        rigError.value = true;
        return new Map<number, RigCatalogEntry>();
      }),
      structureRigSize(structure as StructureKind),
    ]);
    catalog.value = entries;
    rigSize.value = size;
  },
  { immediate: true },
);
const reactionRigDefs = useReactionRigDefs();
const rigOptions = computed(() => {
  if (isReaction.value) {
    return reactionRigDefs.value.filter((def) => def.size === (draft.structure === 'athanor' ? 'M' : 'L')).map((def) => ({
      value: def.typeID,
      label: props.nameOf(def.typeID),
    }));
  }
  return [...catalog.value.values()]
    .filter((rig) => rig.size === rigSize.value)
    .map((rig) => ({ value: rig.typeID, label: props.nameOf(rig.typeID) }))
    .sort((a, b) => a.label.localeCompare(b.label));
});
const maxRigs = computed(() => (isReaction.value ? MAX_REACTION_RIGS : MAX_MANUFACTURING_RIGS));
const onRigs = (ids: number[]) => {
  draft.rigs = ids.slice(0, maxRigs.value);
};
const onStructure = (value: FacilityStructure) => {
  draft.structure = value;
  draft.rigs = [];
};

const save = async () => {
  if (!draft.name.trim()) draft.name = draft.id;
  await profiles.upsert('facility', JSON.parse(JSON.stringify(draft)) as FacilityProfile);
};
const create = async () => {
  const id = `facility-${Date.now().toString(36)}`;
  const fresh: FacilityProfile = {
    id,
    name: i18n.t('plan.facility.newName'),
    structure: 'raitaru',
    systemID: 30000142,
    rigs: [],
    taxByActivity: { manufacturing: 0.0025, invention: 0.0025, copying: 0.0025 },
  };
  await profiles.upsert('facility', fresh);
  selectedId.value = id;
};
const remove = async () => {
  if (PROTECTED_IDS.has(draft.id)) return;
  await profiles.remove('facility', draft.id);
  selectedId.value = profiles.facilities[0]?.id ?? '';
};
</script>

<template>
  <n-drawer :show="show" width="min(440px, 100vw)" placement="right" @update:show="(value: boolean) => emit('update:show', value)">
    <n-drawer-content :title="i18n.t('plan.facility.drawerTitle')" closable>
      <div class="bp-body">
        <div class="bp-row">
          <label class="bp-field" style="flex: 1">
            <span>{{ i18n.t('plan.facility.profile') }}</span>
            <n-select v-model:value="selectedId" :options="profiles.facilities.map((f) => ({ value: f.id, label: f.name }))" size="small" />
          </label>
          <n-button size="small" @click="create">{{ i18n.t('plan.facility.new') }}</n-button>
        </div>
        <template v-if="draft.id">
          <label class="bp-field">
            <span>{{ i18n.t('plan.facility.name') }}</span>
            <n-input v-model:value="draft.name" size="small" />
          </label>
          <label class="bp-field">
            <span>{{ i18n.t('plan.facility.structureLabel') }}</span>
            <n-select
              :value="draft.structure"
              :options="STRUCTURES.map((s) => ({ value: s, label: i18n.t(`plan.facility.structure.${s}`) }))"
              size="small"
              @update:value="onStructure"
            />
          </label>
          <label class="bp-field">
            <span>{{ i18n.t('plan.facility.system') }}</span>
            <n-select
              :value="draft.systemID"
              :options="systemSelectOptions"
              filterable
              remote
              size="small"
              :placeholder="i18n.t('plan.facility.systemSearch')"
              @search="onSystemSearch"
              @update:value="(value: number) => (draft.systemID = value)"
            />
          </label>
          <div class="bp-row">
            <label v-for="activity in taxActivities" :key="activity" class="bp-field">
              <span>{{ i18n.t('plan.facility.taxFor', { activity: i18n.t(`plan.activity.${activity}`) }) }}</span>
              <n-input-number :value="taxPercent(activity)" :min="0" :max="100" :precision="2" size="small" @update:value="(v: number | null) => setTax(activity, v)">
                <template #suffix>%</template>
              </n-input-number>
            </label>
          </div>
          <label v-if="draft.structure !== 'npc'" class="bp-field">
            <span>{{ i18n.t('plan.facility.rigs', { max: maxRigs }) }}</span>
            <n-select :value="draft.rigs" :options="rigOptions" multiple filterable size="small" :max-tag-count="3" @update:value="onRigs" />
          </label>
          <p v-if="rigError" class="bp-note">{{ i18n.t('industry.setup.rigIndexMissing') }}</p>
          <p v-if="isReaction" class="bp-note">{{ i18n.t('plan.facility.reactionRigNote') }}</p>
          <p v-else class="bp-note">{{ i18n.t('plan.facility.scienceNote') }}</p>
          <div class="bp-row">
            <n-button type="primary" size="small" @click="save">{{ i18n.t('plan.facility.save') }}</n-button>
            <n-button size="small" :disabled="PROTECTED_IDS.has(draft.id)" @click="remove">{{ i18n.t('plan.facility.delete') }}</n-button>
          </div>
        </template>
      </div>
    </n-drawer-content>
  </n-drawer>
</template>
