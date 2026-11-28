<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  getCategory,
  getGroup,
  pickLocale,
  type SdeCategory,
  type SdeGroup,
  type SdeType,
} from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';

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

const groupName = computed(() => (group.value ? pickLocale(group.value.name, lang.value) : ''));
const categoryName = computed(() =>
  category.value ? pickLocale(category.value.name, lang.value) : '',
);
const typeName = computed(() => (props.type ? pickLocale(props.type.name, lang.value) : ''));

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
};

watch([() => props.type?.groupID, () => props.group_id, () => props.category_id], load, {
  immediate: true,
});
</script>

<template>
  <div v-if="loading" class="data-row-skeleton"><n-skeleton text style="width: 30%" /></div>
  <nav v-else class="pathbar">
    <RouterLink :to="{ name: 'categories' }">{{ $t('types.category') }}</RouterLink>
    <template v-if="category">
      <span class="sep" aria-hidden="true">/</span>
      <RouterLink
        :to="{ name: 'category', params: { categoryid: category.categoryID } }"
        :class="{ 'is-unpublished': !category.published }"
      >
        {{ categoryName }}
      </RouterLink>
    </template>
    <template v-if="group">
      <span class="sep" aria-hidden="true">/</span>
      <RouterLink
        :to="{ name: 'group', params: { groupid: group.groupID } }"
        :class="{ 'is-unpublished': !group.published }"
      >
        {{ groupName }}
      </RouterLink>
    </template>
    <template v-if="typeName">
      <span class="sep" aria-hidden="true">/</span>
      <span class="current">{{ typeName }}</span>
    </template>
  </nav>
</template>

<style scoped>
.pathbar .is-unpublished {
  color: var(--warn);
}
</style>
