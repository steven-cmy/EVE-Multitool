<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { useI18n } from 'vue-i18n';
import { useCopyFlash } from './copyValue';

/**
 * 点击复制数值：显示的文字放在插槽里（带千分位、单位都行），点击后复制 `value` 的实际数值（不带千分位和单位）。
 * 复制成功后短暂高亮；`value` 不是有限数字时不可点。
 */
const props = defineProps<{ value: number | null | undefined }>();
const { t } = useI18n();
const { flashed, copy } = useCopyFlash();
</script>

<template>
  <span
    class="copy-value"
    :class="{ 'copy-value--flash': flashed }"
    v-tip="t('app.clickToCopy')"
    @click="copy(props.value)"
  >
    <slot />
  </span>
</template>

<style scoped>
.copy-value {
  cursor: copy;
  white-space: nowrap;
  border-radius: 2px;
  transition: background-color 0.4s ease;
}
.copy-value:hover {
  text-decoration: underline dotted;
  text-underline-offset: 3px;
}
.copy-value--flash {
  background: var(--ok-soft, rgba(76, 175, 80, 0.25));
  transition: none;
}
</style>
