<script setup lang="ts">
import TabError from './TabError.vue';
import { ref, watch } from 'vue';
import {
  getGroup,
  loadFittingIndexRows,
  loadTypeRelations,
  type SdeType,
} from '@/core/sde';
import {
  chargesForWeapon,
  fittingsForShip,
  type UsageSection,
} from '@/modules/items/domain/usage';
import UsageList from './UsageList.vue';

/** Used with：配合本物品使用的物品（武器 → 弹药，船 → 限定它的装备 / 改装件 / 子系统） */
const props = defineProps<{ type: SdeType }>();

const SHIP_CATEGORY = 6;
const MODULE_CATEGORY = 7;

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

    if (categoryID === MODULE_CATEGORY) {
      const relations = await loadTypeRelations();
      result.push({ key: 'charge', entries: chargesForWeapon(relations, type.typeID) });
    }
    if (categoryID === SHIP_CATEGORY) {
      const rows = await loadFittingIndexRows();
      result.push({
        key: 'fitting',
        entries: fittingsForShip(rows, { typeID: type.typeID, groupID: type.groupID }),
      });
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
  <UsageList v-else :sections="sections" section-prefix="types.usage.with" />
</template>
