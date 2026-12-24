<script setup lang="ts">
/** 从生产计划打开的：说明是给哪个组件算的，把选择带回去；单独使用时可以加成新目标 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { choiceLocation, type ChoiceRequest, type PlanChoice } from '@/modules/industry/domain/plan/choice';

const props = defineProps<{
  request?: ChoiceRequest;
  /** 现在页面上算的还是计划要的那个组件 */
  matches: boolean;
  name: string;
  choice?: Omit<PlanChoice, 'plan'>;
}>();
const i18n = useI18n();
const back = computed(() => !!props.request && props.matches);
const target = computed(() => props.choice && choiceLocation(back.value ? { ...props.choice, quantity: undefined, plan: props.request!.plan } : props.choice));
</script>

<template>
  <div v-if="target" class="plan-choice">
    <strong v-if="back">{{ i18n.t('plan.choice.for', { name }) }}</strong>
    <router-link :to="target">{{ i18n.t(back ? 'plan.choice.back' : 'plan.choice.add', { name }) }}</router-link>
  </div>
</template>

<style scoped>
.plan-choice {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s4);
  font-size: var(--t-sm);
}
</style>
