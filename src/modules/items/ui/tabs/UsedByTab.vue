<script setup lang="ts">
import TabError from './TabError.vue';
import { ref, watch } from 'vue';
import {
  getGroup,
  loadFittingIndexRows,
  loadTypeRelations,
  type SdeType,
} from '@/core/sde';
import { getBlueprintTable } from '@/core/sde/industry';
import {
  blueprintConsumers,
  shipsForFitting,
  skillDependents,
  weaponsForCharge,
  type UsageSection,
} from '@/modules/items/domain/usage';
import UsageList from './UsageList.vue';
import { SKILL_CATEGORY } from '@/core/modules/typeTabs';

/** Used by：消耗 / 要求本物品的物品（见 tools/typeUsage/usage.ts 的语义约定） */
const props = defineProps<{ type: SdeType }>();

const CHARGE_CATEGORY = 8;
const MODULE_CATEGORY = 7;
const SUBSYSTEM_CATEGORY = 32;

const sections = ref<UsageSection[]>([]);
const loading = ref(true);
const error = ref<string>();

const load = async () => {
  loading.value = true;
  error.value = undefined;
  sections.value = [];
  const type = props.type;
  try {
    const categoryID = (await getGroup(type.groupID))?.categoryID;
    const result: UsageSection[] = [];

    if (categoryID === SKILL_CATEGORY) {
      const relations = await loadTypeRelations();
      result.push({ key: 'skill', entries: skillDependents(relations, type.typeID) });
    }
    if (categoryID === CHARGE_CATEGORY) {
      const relations = await loadTypeRelations();
      result.push({ key: 'weapon', entries: weaponsForCharge(relations, type.typeID) });
    }
    if (categoryID !== SKILL_CATEGORY) {
      const [blueprints, rows] = await Promise.all([
        getBlueprintTable(),
        categoryID === MODULE_CATEGORY || categoryID === SUBSYSTEM_CATEGORY
          ? loadFittingIndexRows()
          : Promise.resolve([]),
      ]);
      result.push(...blueprintConsumers(blueprints, type.typeID));
      const ships = shipsForFitting(rows, type.typeID);
      if (ships.length > 0) {
        result.push({ key: 'ship', entries: ships });
      }
    }
    if (props.type.typeID === type.typeID) {
      sections.value = result;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(() => props.type.typeID, load, { immediate: true });
</script>

<template>
  <n-spin v-if="loading" size="small" />
  <TabError v-else-if="error" :message="error" @retry="load" />
  <UsageList v-else :sections="sections" section-prefix="types.usage.by" />
</template>
