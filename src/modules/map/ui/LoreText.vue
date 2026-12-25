<template>
  <div>
    <EveHtml ref="content" :id="id" :text="text" class="text" :class="{ short: !open }" />
    <button
      v-if="long"
      type="button"
      :aria-expanded="open"
      :aria-controls="id"
      @click="open = !open"
    >
      {{ $t(open ? 'map.detail.less' : 'map.detail.more') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue';
import EveHtml from '@/shared/ui/EveHtml.vue';

/** 官方简介：先显示几行，长的可以展开 */
const props = defineProps<{ text: string }>();
const id = useId();
const content = ref<InstanceType<typeof EveHtml>>();
const open = ref(false);
const long = ref(false);
watch(
  () => props.text,
  async () => {
    open.value = false;
    await nextTick();
    const el = content.value?.$el as HTMLElement | undefined;
    long.value = !!el && el.scrollHeight > el.clientHeight + 1;
  },
  { immediate: true },
);
</script>

<style scoped>
.text {
  white-space: pre-line;
}
.short {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  line-clamp: 4;
}
button {
  background: none;
  border: 0;
  padding: 0;
  color: var(--accent);
  cursor: pointer;
}
</style>
