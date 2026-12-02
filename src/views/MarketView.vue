<template>
  <n-result v-if="error" status="error" :title="$t('types.loadFailed')" :description="error" />
  <n-result
    v-else-if="notFound"
    status="404"
    :title="$t('types.notFound.title')"
    :description="$t('types.notFound.description')"
  />

  <section v-else class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('market.kicker') }}</span>
      <h1>{{ title }}</h1>
      <span class="spacer"></span>
      <nav v-if="!loading" class="pathbar market-path">
        <RouterLink :to="{ name: 'market' }">{{ $t('types.market') }}</RouterLink>
        <template v-for="group in parents" :key="group.marketGroupID">
          <span class="sep" aria-hidden="true">/</span>
          <RouterLink
            :to="{ name: 'market-group', params: { marketgroupid: group.marketGroupID } }"
          >
            {{ groupName(group) }}
          </RouterLink>
        </template>
      </nav>
    </header>

    <div v-if="loading" class="panel-body data-list">
      <div v-for="index in 5" :key="`skeleton-${index}`" class="data-row-skeleton">
        <n-skeleton text style="width: 30%" />
      </div>
    </div>

    <div v-else-if="children.length > 0" class="panel-body data-list">
      <MarketGroupRow
        v-for="child in sortedChildren"
        :key="child.marketGroupID"
        :to="{ name: 'market-group', params: { marketgroupid: child.marketGroupID } }"
        :name="groupName(child)"
        :description="firstLine(child)"
        :icon-id="child.iconID"
        :icon-type-id="representatives?.byMarketGroup.get(child.marketGroupID)"
      />
    </div>

    <template v-else-if="pagedIds.length > 0">
      <div class="panel-body data-list">
        <TypeListItems v-for="id in pagedIds" :key="id" :id="id" type="type" />
      </div>
      <footer class="panel-foot">
        <n-pagination
          :item-count="typeIds.length"
          :page-sizes="[10, 25, 50, 100]"
          show-quick-jumper
          show-size-picker
          :page="page"
          :page-size="pageSize"
          @update:page="page = $event"
          @update:page-size="pageSize = $event"
        />
      </footer>
    </template>

    <div v-else class="panel-body">
      <div class="empty-note">{{ $t('types.empty') }}</div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import MarketGroupRow from '@/components/Market/MarketGroupRow.vue';
import {
  getMarketGroup,
  getMarketGroupPath,
  getRepresentativeTypes,
  getType,
  listMarketGroupChildren,
  pickLocale,
  type RepresentativeTypes,
  type SdeMarketGroup,
  type SdeType,
} from '@/api/sde';
import { getMarketGroupTypeIds } from '@/api/market';
import TypeListItems from '@/components/Type/TypeListItems.vue';
import { useLanguageStore } from '@/stores/LanguageStore';

const props = defineProps({
  marketgroupid: {
    type: String,
    required: false,
  },
});

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(true);
const error = ref<string>();
const notFound = ref(false);
const group = ref<SdeMarketGroup>();
const parents = ref<SdeMarketGroup[]>([]);
const children = ref<SdeMarketGroup[]>([]);
const typeIds = ref<number[]>([]);
const representatives = ref<RepresentativeTypes>();
const page = ref(1);
const pageSize = ref(10);

const groupId = computed(() => (props.marketgroupid ? Number(props.marketgroupid) : undefined));

const groupName = (entry: SdeMarketGroup) => pickLocale(entry.name, lang.value);

const firstLine = (entry: SdeMarketGroup): string => {
  const description = pickLocale(entry.description, lang.value) ?? '';
  return description.split('\n')[0] ?? '';
};

const sortedChildren = computed(() =>
  [...children.value].sort((a, b) => groupName(a).localeCompare(groupName(b))),
);

const title = computed(() =>
  group.value ? groupName(group.value) : i18n.t('market.title'),
);

const pagedIds = computed(() =>
  typeIds.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
);

const load = async () => {
  loading.value = true;
  error.value = undefined;
  notFound.value = false;
  children.value = [];
  typeIds.value = [];
  parents.value = [];
  group.value = undefined;
  page.value = 1;

  try {
    const id = groupId.value;

    if (id === undefined) {
      children.value = await listMarketGroupChildren(null);
      return;
    }

    if (!Number.isFinite(id)) {
      notFound.value = true;
      return;
    }

    const entry = await getMarketGroup(id);
    if (!entry) {
      notFound.value = true;
      return;
    }

    group.value = entry;
    parents.value = await getMarketGroupPath(id);

    if (entry.hasTypes) {
      const ids = await getMarketGroupTypeIds(id);
      const types = await Promise.all(ids.map((typeId) => getType(typeId)));
      typeIds.value = types
        .filter((type): type is SdeType => Boolean(type) && type!.published === true)
        .map((type) => type.typeID);
    } else {
      children.value = await listMarketGroupChildren(id);
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(groupId, load, { immediate: true });

// 图标是锦上添花：索引加载失败时保持通用图标，不影响列表
getRepresentativeTypes()
  .then((value) => (representatives.value = value))
  .catch(() => undefined);
</script>

<style scoped>
.spacer {
  flex: 1;
}

.market-path {
  flex-wrap: wrap;
}

.market-path a {
  color: var(--muted);
  text-decoration: none;
}

.market-path a:hover {
  color: var(--accent);
}

.market-group-row {
  display: flex;
  align-items: flex-start;
  gap: var(--s4);
  padding: var(--s4) var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  color: inherit;
  text-decoration: none;
  min-width: 0;
}

.market-group-row:hover {
  border-color: var(--accent-dim);
}

.market-group-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--muted);
}

.market-group-text {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  min-width: 0;
}

.market-group-name {
  color: var(--text);
  font-weight: 600;
}

.market-group-desc {
  color: var(--muted);
  font-size: var(--t-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
