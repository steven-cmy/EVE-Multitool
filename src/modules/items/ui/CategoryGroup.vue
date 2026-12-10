<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { LayoutGrid } from '@vicons/tabler';
import {
  getCategory,
  getGroup,
  getRepresentativeTypes,
  pickLocale,
  type RepresentativeTypes,
  type SdeCategory,
  type SdeGroup,
  type SdeType,
} from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import PathCrumbs, { type CrumbItem } from './PathCrumbs.vue';

/** 物品 / 分组 / 分类页顶部的「分类 › 分组」路径 */
const props = defineProps({
  type: {
    type: Object as () => SdeType | undefined,
    default: undefined,
  },
  group_id: String,
  category_id: String,
});

const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(true);
const group = ref<SdeGroup>();
const category = ref<SdeCategory>();
const representatives = ref<RepresentativeTypes>();

const items = computed<CrumbItem[]>(() => {
  const result: CrumbItem[] = [];
  if (category.value) {
    result.push({
      key: `c${category.value.categoryID}`,
      name: pickLocale(category.value.name, lang.value),
      to: { name: 'category', params: { categoryid: category.value.categoryID } },
      iconId: category.value.iconID,
      iconTypeId: representatives.value?.byCategory.get(category.value.categoryID),
      warn: !category.value.published,
    });
  }
  if (group.value) {
    result.push({
      key: `g${group.value.groupID}`,
      name: pickLocale(group.value.name, lang.value),
      to: { name: 'group', params: { groupid: group.value.groupID } },
      iconId: group.value.iconID,
      iconTypeId: representatives.value?.byGroup.get(group.value.groupID),
      warn: !group.value.published,
    });
  }
  return result;
});

const load = async () => {
  loading.value = true;
  try {
    const groupId = props.group_id ? Number(props.group_id) : props.type?.groupID;
    group.value = groupId ? await getGroup(groupId) : undefined;

    const categoryId = props.category_id ? Number(props.category_id) : group.value?.categoryID;
    category.value = categoryId ? await getCategory(categoryId) : undefined;
  } catch (error) {
    console.error('SDE query failed:', error);
  } finally {
    loading.value = false;
  }
  // 代表物品图标只是装饰：取不到也不挡住路径
  getRepresentativeTypes()
    .then((value) => {
      representatives.value = value;
    })
    .catch(() => undefined);
};

watch([() => props.type?.groupID, () => props.group_id, () => props.category_id], load, {
  immediate: true,
});
</script>

<template>
  <div v-if="loading" class="data-row-skeleton"><n-skeleton text style="width: 30%" /></div>
  <PathCrumbs
    v-else
    :label="$t('types.path.inventory')"
    :root-label="$t('types.category')"
    :root-to="{ name: 'categories' }"
    :root-icon="LayoutGrid"
    :items="items"
  />
</template>
