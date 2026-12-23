<template>
  <n-input-number
    size="small"
    class="quantity"
    :value="value"
    :min="1"
    :max="MAX_QUANTITY"
    :input-props="{ 'aria-label': `${$t('starbase.structures.quantity')} ${name}` }"
    @update:value="update"
  />
</template>

<script setup lang="ts">
import { MAX_QUANTITY } from '../domain/plan';

/** 建筑数量，边输入边更新。不能设 precision：设了以后要等失去焦点才更新 */
defineProps<{ value: number; name: string }>();
const emit = defineEmits<{ update: [quantity: number] }>();
/** 清空时不改动，等输入新的数字；小数去掉 */
const update = (quantity: number | null) => {
  if (quantity) emit('update', Math.floor(quantity));
};
</script>

<style scoped>
.quantity {
  width: 100px;
}
</style>
