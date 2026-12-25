<template>
  <div class="send">
    <n-space size="small" align="center">
      <n-button size="small" type="primary" :loading="sending" @click="send(false)">
        {{ $t(single ? 'map.waypoint.setDestination' : 'map.waypoint.send') }}
      </n-button>
      <n-button size="small" :disabled="sending" @click="send(true)">
        {{ $t(single ? 'map.waypoint.appendOne' : 'map.waypoint.append') }}
      </n-button>
      <n-checkbox v-if="all" v-model:checked="everySystem">{{
        $t('map.waypoint.every')
      }}</n-checkbox>
    </n-space>
    <p v-if="message" role="status" class="muted">{{ message }}</p>
    <!-- 只有点了发送而且缺授权时才请求写路点的权限 -->
    <template v-if="needsLogin">
      <p class="muted">{{ $t('map.waypoint.needScope') }}</p>
      <SSOLogin :scope="scope" :character="store.activeCharacter?.id" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { DEFAULT_SCOPES, SCOPE_WAYPOINT } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import { sendWaypoints, waypointFailure, WaypointError } from '../domain/waypoints';

/** targets：默认要发的星系（按顺序）；all：勾选「发送途中每个星系」时改发这些 */
const props = defineProps<{ targets: number[]; all?: number[]; single?: boolean }>();

const i18n = useI18n();
const store = useTokenStore();
const everySystem = ref(false);
const sending = ref(false);
const needsLogin = ref(false);
const message = ref('');

const scope = computed(() =>
  [...new Set([...(store.activeCharacter?.scopes ?? DEFAULT_SCOPES), SCOPE_WAYPOINT])].join(' '),
);

watch(
  () => `${props.targets.join()}|${props.all?.join() ?? ''}`,
  () => (message.value = ''),
);

const reasonOf = (error: unknown): string => {
  if (error instanceof WaypointError) {
    return i18n.t(`map.waypoint.${waypointFailure(error.status)}`, { status: error.status });
  }
  // esiFetch 限流时抛的对象自带翻译好的说明
  const text = (error as { message?: string }).message ?? String(error);
  return (error as { __rateLimited?: boolean }).__rateLimited
    ? text
    : i18n.t('map.waypoint.network', { message: text });
};

const send = async (append: boolean) => {
  message.value = '';
  const character = store.activeCharacter;
  needsLogin.value = !character || !store.hasScope(character.id, SCOPE_WAYPOINT);
  if (needsLogin.value || !character) return;
  const targets = everySystem.value && props.all ? props.all : props.targets;
  if (!targets.length) return;
  sending.value = true;
  let sent = 0;
  try {
    const token = await store.getValidAccessToken(character.id);
    if (!token) {
      needsLogin.value = true;
      return;
    }
    const status = await sendWaypoints(token, targets, {
      append,
      onProgress: (count) => {
        sent = count;
        message.value = i18n.t('map.waypoint.progress', { sent, total: targets.length });
      },
    });
    message.value = i18n.t('map.waypoint.done', {
      count: targets.length,
      name: character.name,
      status,
    });
  } catch (error) {
    if (error instanceof WaypointError && waypointFailure(error.status) === 'auth') {
      needsLogin.value = true;
    }
    message.value = i18n.t('map.waypoint.failed', { sent, reason: reasonOf(error) });
  } finally {
    sending.value = false;
  }
};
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
