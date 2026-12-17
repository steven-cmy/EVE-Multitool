<template>
  <div class="send">
    <n-space size="small" align="center">
      <n-button size="small" type="primary" :loading="sending" @click="send">
        {{ $t('map.waypoint.send') }}
      </n-button>
      <n-checkbox v-model:checked="everySystem">{{ $t('map.waypoint.every') }}</n-checkbox>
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
import { sendWaypoints, WaypointError } from '../domain/waypoints';

/** route：路线上的全部星系；stops：起点、途经点、终点 */
const props = defineProps<{ route: number[]; stops: number[] }>();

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
  () => props.route.join(),
  () => (message.value = ''),
);

const send = async () => {
  message.value = '';
  const character = store.activeCharacter;
  needsLogin.value = !character || !store.hasScope(character.id, SCOPE_WAYPOINT);
  if (needsLogin.value || !character) return;
  const targets = (everySystem.value ? props.route : props.stops).slice(1);
  if (!targets.length) return;
  sending.value = true;
  try {
    const token = await store.getValidAccessToken(character.id);
    if (!token) {
      needsLogin.value = true;
      return;
    }
    await sendWaypoints(token, targets, (sent) => {
      message.value = i18n.t('map.waypoint.progress', { sent, total: targets.length });
    });
    message.value = i18n.t('map.waypoint.done', { count: targets.length, name: character.name });
  } catch (error) {
    message.value = i18n.t('map.waypoint.failed', {
      sent: error instanceof WaypointError ? error.sent : 0,
      message: (error as Error).message,
    });
  } finally {
    sending.value = false;
  }
};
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
