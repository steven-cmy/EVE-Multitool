<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getImageUrl, type CATEGORY } from '@/core/images';

/** 联盟、军团、舰船、角色的小图标；取不到时留一个同样大小的空位，不让版面跳动 */
const props = defineProps<{
  category: CATEGORY;
  id?: number;
  size?: number;
  title?: string;
  /** 给了就把图标做成新标签页打开的链接 */
  href?: string;
  /** 给了就把图标做成站内链接（同页打开） */
  to?: string;
}>();

const failed = ref(false);
watch(
  () => [props.category, props.id],
  () => (failed.value = false),
);

const px = computed(() => props.size ?? 24);
const src = computed(() => {
  if (!props.id) return undefined;
  try {
    // 请求 2 倍尺寸，高分屏更清晰；图片服务只接受 32 以上的 2 的幂
    const want = px.value * 2;
    const size = [32, 64, 128, 256].find((s) => s >= want) ?? 256;
    return getImageUrl({ category: props.category, id: props.id, size });
  } catch {
    return undefined;
  }
});
</script>

<template>
  <router-link v-if="to" :to="to" class="eve-img-link" draggable="false" @click.stop>
    <img
      v-if="src && !failed"
      :src="src"
      :width="px"
      :height="px"
      :title="title"
      alt=""
      draggable="false"
      loading="lazy"
      class="eve-img"
      @error="failed = true"
    />
    <span v-else class="eve-img eve-img-empty" :style="{ width: `${px}px`, height: `${px}px` }" />
  </router-link>
  <a
    v-else-if="href"
    :href="href"
    target="_blank"
    rel="noopener noreferrer"
    class="eve-img-link"
    draggable="false"
    @click.stop
  >
    <img
      v-if="src && !failed"
      :src="src"
      :width="px"
      :height="px"
      :title="title"
      alt=""
      draggable="false"
      loading="lazy"
      class="eve-img"
      @error="failed = true"
    />
    <span v-else class="eve-img eve-img-empty" :style="{ width: `${px}px`, height: `${px}px` }" />
  </a>
  <img
    v-else-if="src && !failed"
    :src="src"
    :width="px"
    :height="px"
    :title="title"
    alt=""
    draggable="false"
    loading="lazy"
    class="eve-img"
    @error="failed = true"
  />
  <span v-else class="eve-img eve-img-empty" :style="{ width: `${px}px`, height: `${px}px` }" />
</template>

<style scoped>
.eve-img {
  display: inline-block;
  flex: none;
  border-radius: 2px;
  object-fit: contain;
  vertical-align: middle;
}
.eve-img-link {
  display: inline-flex;
  flex: none;
  line-height: 0;
}
.eve-img-empty {
  background: var(--panel-2);
}
</style>
