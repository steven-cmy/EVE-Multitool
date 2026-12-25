<script setup lang="ts">
import { computed, inject, ref, shallowRef, watch } from 'vue';
import {
  getSearchRowMap,
  getUnpublishedRows,
  groupByMeta,
  loadVariationIndex,
  pickLocale,
  searchRowName,
  variationsOf,
  type SdeSearchRow,
  type SdeType,
  type VariationIndex,
} from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { shownKind } from '@/modules/items/domain/blueprintKinds';
import { useBrowseStore } from '@/modules/items/store/BrowseStore';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import FinePrint from '@/shared/ui/FinePrint.vue';
import { BLUEPRINT_KIND, useBlueprintKinds } from '../useBlueprintKinds';
import TabError from './TabError.vue';

/** 衍生型：同一变种家族的物品，按元组分组；蓝图列出产物各衍生型的蓝图 */
const props = defineProps<{ type: SdeType }>();

const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());
const browse = useBrowseStore();
const wantedKind = inject(BLUEPRINT_KIND, undefined);

const index = shallowRef<VariationIndex>();
const rows = shallowRef<Map<number, SdeSearchRow>>(new Map());
const loading = ref(true);
const error = ref<string>();

const entries = computed(() =>
  index.value ? variationsOf(index.value, props.type.typeID, browse.showUnpublished) : [],
);

const load = async () => {
  loading.value = true;
  error.value = undefined;
  try {
    const [data, published] = await Promise.all([loadVariationIndex(), getSearchRowMap()]);
    index.value = data;
    rows.value = published;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};
void load();

/** 未发布物品的名称在单独的文件里，列表里有才下载 */
const hidden = shallowRef<Map<number, SdeSearchRow>>(new Map());
watch(
  () => entries.value.some((entry) => !entry.published),
  async (needed) => {
    if (!needed || hidden.value.size > 0) return;
    const list = await getUnpublishedRows().catch(() => []);
    hidden.value = new Map(list.map((row) => [row[0], row]));
  },
  { immediate: true },
);

const nameOf = (typeID: number): string => {
  if (typeID === props.type.typeID) return pickLocale(props.type.name, lang.value) || String(typeID);
  const row = rows.value.get(typeID) ?? hidden.value.get(typeID);
  return row ? searchRowName(row, lang.value) : String(typeID);
};

const flags = computed(
  () =>
    new Map(
      entries.value.flatMap((entry): [number, number][] =>
        entry.blueprintFlags === undefined ? [] : [[entry.typeID, entry.blueprintFlags]],
      ),
    ),
);
const kinds = useBlueprintKinds(flags);
const isBlueprint = computed(() => flags.value.size > 0);

const sections = computed(() =>
  groupByMeta(
    entries.value
      .map((entry) => {
        const known = kinds.value.get(entry.typeID);
        return {
          typeID: entry.typeID,
          metaGroupID: entry.metaGroupID,
          name: nameOf(entry.typeID),
          known,
          icon: known && shownKind(known, wantedKind?.value),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, lang.value)),
    (entry) => entry.metaGroupID,
  ),
);
</script>

<template>
  <n-spin v-if="loading" size="small" />
  <TabError v-else-if="error" :message="error" @retry="load" />
  <n-empty v-else-if="entries.length === 0" :description="$t('types.usage.empty')" />
  <div v-else class="variations">
    <section v-for="section in sections" :key="section.metaGroupID">
      <h3 class="variations-title">
        {{ pickLocale(index?.metaGroups.get(section.metaGroupID), lang) || $t('types.attributes.other') }}
        <span class="variations-count num">{{ section.entries.length }}</span>
      </h3>
      <ul class="variations-items">
        <li
          v-for="entry in section.entries"
          :key="entry.typeID"
          :class="{ 'is-current': entry.typeID === type.typeID }"
          :aria-current="entry.typeID === type.typeID ? 'true' : undefined"
        >
          <TypeLabel :type-id="entry.typeID" :name="entry.name" :variation="entry.icon" />
          <span v-if="entry.known" class="variations-kinds">
            <span v-if="entry.known.bp" class="kind-tag" :title="$t('types.blueprint.original')">BPO</span>
            <span v-if="entry.known.bpc" class="kind-tag" :title="$t('types.blueprint.copy')">BPC</span>
            <span v-if="!entry.known.bp && !entry.known.bpc" class="kind-none">{{
              $t('types.blueprint.unknown')
            }}</span>
          </span>
        </li>
      </ul>
    </section>
    <FinePrint v-if="isBlueprint">{{ $t('types.blueprint.note') }}</FinePrint>
  </div>
</template>

<style scoped>
.variations {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
}

.variations-title {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0 0 var(--s3);
  font-size: var(--t-sm);
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--warn);
}

.variations-count {
  font-size: var(--t-xs);
  font-weight: 400;
  color: var(--dim);
}

.variations-items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
  gap: var(--s2) var(--s6);
  margin: 0;
  padding: 0;
  list-style: none;
}

.variations-items li {
  display: flex;
  align-items: center;
  gap: var(--s3);
  min-width: 0;
}

.is-current {
  color: var(--accent);
}

.variations-kinds {
  display: inline-flex;
  flex: none;
  gap: var(--s2);
}

.kind-tag {
  padding: 0 0.35em;
  border: 1px solid var(--line);
  color: var(--text);
  font-size: var(--t-xs);
}

.kind-none {
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
