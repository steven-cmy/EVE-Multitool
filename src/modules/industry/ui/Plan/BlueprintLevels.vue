<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PlanNode } from '@/modules/industry/domain/plan/resolve';

/** 组件蓝图的 ME / TE 标签：点开可以改，改过的记在蓝图库的手填里。拷贝、发明和买来的在图纸来源里设，不能在这里改。 */
const props = defineProps<{ node: PlanNode; name: string }>();
const emit = defineEmits<{ save: [value: { me: number; te: number } | undefined] }>();
const i18n = useI18n();

const open = ref(false);
const me = ref(props.node.me);
const te = ref(props.node.te);
watch(open, (shown) => {
  if (!shown) return;
  me.value = props.node.me;
  te.value = props.node.te;
});
const save = (value: { me: number; te: number } | undefined) => {
  emit('save', value);
  open.value = false;
};
</script>

<template>
  <span v-if="node.origin !== 'library' && node.origin !== 'assumed'">ME{{ node.me }}/TE{{ node.te }}</span>
  <n-popover v-else v-model:show="open" trigger="click" placement="bottom-start">
    <template #trigger>
      <button type="button" class="plan-levels" :aria-label="i18n.t('plan.tree.editLevels', { name })">ME{{ node.me }}/TE{{ node.te }}</button>
    </template>
    <form class="plan-levels-form" @submit.prevent="save({ me, te })">
      <label>ME <n-input-number v-model:value="me" :min="0" :max="10" :precision="0" size="small" /></label>
      <label>TE <n-input-number v-model:value="te" :min="0" :max="20" :precision="0" size="small" /></label>
      <n-button size="small" type="primary" attr-type="submit">{{ i18n.t('plan.tree.levelsApply') }}</n-button>
      <n-button v-if="node.blueprint?.source === 'manual'" size="small" @click="save(undefined)">{{ i18n.t('prices.restore') }}</n-button>
    </form>
  </n-popover>
</template>

<style scoped>
.plan-levels {
  padding: 0;
  border: 0;
  border-bottom: 1px dotted currentColor;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.plan-levels:hover {
  color: var(--text);
}
.plan-levels-form {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--s2);
}
.plan-levels-form label {
  display: grid;
  gap: 2px;
  width: 90px;
}
</style>
