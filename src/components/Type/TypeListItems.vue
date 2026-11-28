<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  getCategory,
  getGroup,
  getType,
  listGroupsByCategory,
  listTypeIdsByGroup,
  pickLocale,
  type SdeCategory,
  type SdeGroup,
  type SdeType,
} from '@/api/sde';
import TypeImage from '@/components/Type/TypeImage.vue';
import { useLanguageStore } from '@/stores/LanguageStore';

type ItemType = 'type' | 'group' | 'category';

const props = defineProps({
  id: {
    type: Number,
  },
  type: {
    type: String as () => ItemType,
    validator: (value: string) => ['type', 'group', 'category'].includes(value),
  },
});

const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(true);
const data = ref<SdeType | SdeGroup | SdeCategory>();
const childCount = ref<number>();
const typeId = computed(() => props.id ?? 0);

const linkName = computed(() => {
  switch (props.type) {
    case 'type':
      return 'types-showinfo';
    case 'group':
      return 'group';
    default:
      return 'category';
  }
});

const linkParams = computed(() => {
  switch (props.type) {
    case 'type':
      return { typeid: props.id };
    case 'group':
      return { groupid: props.id };
    default:
      return { categoryid: props.id };
  }
});

const name = computed(() => (data.value ? pickLocale(data.value.name, lang.value) : ''));

const description = computed(() => {
  const entry = data.value;
  if (entry && 'description' in entry && entry.description) {
    return pickLocale(entry.description, lang.value).replace(/<[^>]+>/g, '');
  }
  return '';
});

const load = async () => {
  loading.value = true;
  data.value = undefined;
  childCount.value = undefined;
  const id = props.id;
  if (!id || !props.type) {
    loading.value = false;
    return;
  }
  try {
    if (props.type === 'type') {
      data.value = await getType(id);
    } else if (props.type === 'group') {
      data.value = await getGroup(id);
      childCount.value = (await listTypeIdsByGroup(id, true)).length;
    } else {
      data.value = await getCategory(id);
      childCount.value = (await listGroupsByCategory(id)).length;
    }
  } catch (error) {
    console.error('SDE query failed:', error);
  } finally {
    loading.value = false;
  }
};

watch([() => props.id, () => props.type], load, { immediate: true });
</script>
<template>
  <n-list-item v-if="data">
    <n-thing content-indented>
      <template #avatar>
        <TypeImage v-if="type === 'type'" :typeid="typeId" />
      </template>
      <template #header>
        <n-h2 v-if="loading"><n-skeleton text style="width: 30%"></n-skeleton></n-h2>
        <n-h2 v-else>
          <RouterLink :to="{ name: linkName, params: linkParams }">
            {{ name }}
          </RouterLink>
        </n-h2>
      </template>
      <template v-if="childCount !== undefined" #header-extra>
        <span>{{ childCount }}</span>
      </template>
      <template v-if="description" #description>
        <n-ellipsis style="max-width: 70vw" :tooltip="false">{{ description }}</n-ellipsis>
      </template>
    </n-thing>
  </n-list-item>
</template>
