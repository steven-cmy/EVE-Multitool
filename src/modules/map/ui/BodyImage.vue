<template>
  <router-link
    class="body-image"
    :to="to"
    :title="label"
    :aria-label="label"
    data-test="body-image"
  >
    <img :src="src" alt="" width="64" height="64" @error="plain = true" />
  </router-link>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getImageUrl } from '@/core/images';
import { previewTabOf } from '@/modules/items';

/** 一种实体的渲染图，点开是它的 3D 预览；没有渲染图的（行星、卫星等）用图标，没有预览的打开物品页 */
const props = defineProps<{ typeId: number; name: string }>();
const { t } = useI18n();

const plain = ref(false);
const tab = ref<string>();
watch(
  () => props.typeId,
  async (id) => {
    plain.value = false;
    tab.value = undefined;
    const found = await previewTabOf(id).catch(() => undefined);
    if (id === props.typeId) tab.value = found;
  },
  { immediate: true },
);
const src = computed(() =>
  getImageUrl({
    category: 'types',
    id: props.typeId,
    variation: plain.value ? 'icon' : 'render',
    size: 128,
  }),
);
const to = computed(() => ({
  name: 'types-showinfo',
  params: { typeid: props.typeId },
  query: tab.value ? { tab: tab.value } : {},
}));
const label = computed(() =>
  tab.value ? t('map.local.openPreview', { name: props.name }) : props.name,
);
</script>

<style scoped>
.body-image {
  flex: none;
  line-height: 0;
}
.body-image img {
  width: 64px;
  height: 64px;
  object-fit: contain;
}
</style>
