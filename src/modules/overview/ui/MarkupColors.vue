<template>
  <ColorField
    v-for="(color, index) in colors"
    :key="index"
    :value="color"
    :label="$t('overview.markupColor', { n: index + 1 })"
    :title="$t('overview.markupColor', { n: index + 1 })"
    @update:value="(next) => next && emit('update:text', replaceMarkupColor(text, index, next))"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { markupColors, replaceMarkupColor } from '@/modules/overview/domain/preview';
import ColorField from './ColorField.vue';

/** 文字里用 <color=…> 写死的颜色，每个给一个取色器 */
const props = defineProps<{ text: string }>();
const emit = defineEmits<{ 'update:text': [text: string] }>();
const colors = computed(() => markupColors(props.text));
</script>
