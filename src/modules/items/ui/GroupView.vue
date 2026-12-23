<script setup lang="ts">
import ItemBrowserLayout from '@/modules/items/ui/browse/ItemBrowserLayout.vue';
import BrowserPath from '@/modules/items/ui/browse/BrowserPath.vue';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { getGroup, listTypeIdsByGroup, pickLocale, type SdeGroup } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { typeIconUrl } from '@/shared/type/iconUrl';
import BrowserList from '@/modules/items/ui/browse/BrowserList.vue';
import MarketGroupItem from '@/modules/items/ui/market/MarketGroupItem.vue';

const props = defineProps({
  groupid: {
    type: String,
    required: true,
  },
});

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const langStore = useLanguageStore();

const loading = ref(true);
const error = ref<string>();
const notFound = ref(false);
const group = ref<SdeGroup>();
const typeIds = ref<number[]>([]);
const showUnpublished = ref(route.query.unpublished === '1');

const lang = computed(() => langStore.getShortLocale() ?? 'en');
const title = computed(() =>
  group.value ? pickLocale(group.value.name, lang.value) : i18n.t('types.category'),
);

const load = async () => {
  loading.value = true;
  error.value = undefined;
  notFound.value = false;
  try {
    const id = Number(props.groupid);
    const entry = await getGroup(id);
    if (!entry) {
      notFound.value = true;
      group.value = undefined;
      typeIds.value = [];
      return;
    }
    group.value = entry;
    typeIds.value = await listTypeIdsByGroup(id, showUnpublished.value);
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(() => props.groupid, load, { immediate: true });

/** 物品并入市场页的详情：按钮对应详情里的描述 / 对比 / 市场标签 */
const openType = (id: number, tab: string) => {
  void router.push({ name: 'types-showinfo', params: { typeid: id }, query: { tab } });
};

watch(showUnpublished, load);

// 开关状态放进 query，链接可以分享
watch(showUnpublished, (value) => {
  const query = { ...route.query };
  if (value) {
    query.unpublished = '1';
  } else {
    delete query.unpublished;
  }
  router.replace({ query });
});
</script>

<template>
  <ItemBrowserLayout v-slot="{ crumbs }" mode="category" :group-id="Number(groupid)">
    <n-result v-if="error" status="error" :title="$t('types.loadFailed')" :description="error" />
    <n-result
      v-else-if="notFound"
      status="404"
      :title="$t('types.notFound.title')"
      :description="$t('types.notFound.description')"
    />
    <section v-else class="panel">
      <header class="panel-head">
        <span class="panel-kicker">{{ $t('types.dossier') }}</span>
        <h1>{{ title }}</h1>
        <span v-if="!loading" class="panel-sub">{{
          $t('types.itemsCount', { count: typeIds.length })
        }}</span>
        <span class="spacer"></span>
        <span class="kicker">{{ $t('types.showUnpublished') }}</span>
        <n-switch v-model:value="showUnpublished" size="small" />
      </header>
      <BrowserPath :crumbs="crumbs" />

      <div v-if="loading" class="data-list">
        <div v-for="index in 5" :key="`skeleton-${index}`" class="data-row-skeleton">
          <n-skeleton text style="width: 30%" />
        </div>
      </div>
      <div v-else-if="typeIds.length === 0" class="empty-note">{{ $t('types.empty') }}</div>
      <BrowserList v-else :ids="typeIds" :icon-url="typeIconUrl">
        <template #default="{ id }"><MarketGroupItem :type-id="id" @select="openType" /></template>
      </BrowserList>
    </section>
  </ItemBrowserLayout>
</template>

<style scoped>
.spacer {
  flex: 1;
}
</style>
