<template>
  <div class="send">
    <n-space size="small" align="center">
      <n-button size="small" type="primary" :loading="sending" @click="send(false)">
        {{ $t(single ? 'waypoint.setDestination' : 'waypoint.send') }}
      </n-button>
      <n-button size="small" :disabled="sending" @click="send(true)">
        {{ $t(single ? 'waypoint.appendOne' : 'waypoint.append') }}
      </n-button>
      <n-checkbox v-if="all" v-model:checked="everySystem">{{ $t('waypoint.every') }}</n-checkbox>
    </n-space>
    <p v-if="message" role="status" class="muted">{{ message }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useSendWaypoints } from '@/shared/waypoint/useSendWaypoints';

/** targets：默认要发的星系（按顺序）；all：勾选「发送途中每个星系」时改发这些；every：默认勾选 */
const props = defineProps<{
  targets: number[];
  all?: number[];
  every?: boolean;
  single?: boolean;
}>();

const everySystem = ref(props.every);
watch(
  () => props.every,
  (on) => (everySystem.value = on),
);
const { sending, message, send: sendTargets } = useSendWaypoints();

watch(
  () => `${props.targets.join()}|${props.all?.join() ?? ''}`,
  () => (message.value = ''),
);

const send = (append: boolean) =>
  sendTargets({ targets: everySystem.value && props.all ? props.all : props.targets, append });
// 星图的右键菜单也从这里发，结果显示在这里
defineExpose({ send });
</script>

<style scoped>
.send {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.muted {
  color: var(--muted);
}
</style>
