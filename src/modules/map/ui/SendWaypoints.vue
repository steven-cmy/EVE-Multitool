<template>
  <div class="send">
    <n-space size="small" align="center">
      <n-button size="small" type="primary" :loading="sending" @click="send(false)">
        {{ $t(single ? 'waypoint.setDestination' : 'waypoint.send') }}
      </n-button>
      <n-button size="small" :disabled="sending" @click="send(true)">
        {{ $t(single ? 'waypoint.appendOne' : 'waypoint.append') }}
      </n-button>
      <n-checkbox v-if="all" v-model:checked="everySystem">{{
        $t('waypoint.every')
      }}</n-checkbox>
    </n-space>
    <p v-if="message" role="status" class="muted">{{ message }}</p>
    <!-- 只有点了发送而且缺授权时才请求写路点的权限 -->
    <FloatingNotice v-if="needsLogin" @close="needsLogin = false">
      <p>{{ $t('waypoint.needScope') }}</p>
      <SSOLogin :scope="scope" :character="character?.id" size="small" />
    </FloatingNotice>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import FloatingNotice from '@/shared/ui/FloatingNotice.vue';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import { useSendWaypoints } from '@/shared/waypoint/useSendWaypoints';

/** targets：默认要发的星系（按顺序）；all：勾选「发送途中每个星系」时改发这些 */
const props = defineProps<{ targets: number[]; all?: number[]; single?: boolean }>();

const everySystem = ref(false);
const { sending, needsLogin, message, scope, character, send: sendTargets } = useSendWaypoints();

watch(
  () => `${props.targets.join()}|${props.all?.join() ?? ''}`,
  () => (message.value = ''),
);

const send = (append: boolean) =>
  sendTargets({ targets: everySystem.value && props.all ? props.all : props.targets, append });
// 星图的右键菜单也从这里发，结果和授权提示都显示在这里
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
