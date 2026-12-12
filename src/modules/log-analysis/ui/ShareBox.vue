<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { useLiveSession } from './useLiveSession';
import { createRoom, relayState, roomExists, type RoomErrorKind } from './relayApi';

const props = defineProps<{
  live: ReturnType<typeof useLiveSession>;
  /** 页面里有团队面板标签时，给出切换过去的事件；本机采集页没有。 */
  teamView?: boolean;
  /** 本机采集页只能给出站点地址时，用它拼出团队面板链接。 */
  site?: string;
}>();
const emit = defineEmits<{ view: [code: string] }>();
const { t } = useI18n();
const hideTargets = props.live.hideTargets;
const joinCode = ref('');
const failure = ref<RoomErrorKind | 'notFound' | undefined>();
const busy = ref(false);

const state = computed(() => relayState());
const unavailable = computed(() => ({ none: 'room.noBackend', checking: 'room.relay.checking', offline: 'room.relay.offline', disabled: 'room.relay.disabled', ready: '' })[state.value]);
const failureText = computed(() => {
  if (props.live.shareError.value) return t(`room.errors.${props.live.shareError.value}`);
  switch (failure.value) {
    case 'disabled': return t('room.relay.disabled');
    case 'offline': return t('room.relay.offline');
    case 'rate': return t('live.share.rate');
    case 'failed': return t('live.share.failed');
    case 'notFound': return t('live.share.notFound');
    default: return '';
  }
});

async function newRoom() {
  failure.value = undefined;
  busy.value = true;
  try {
    props.live.share((await createRoom()).code);
  } catch (e) {
    failure.value = (e instanceof Error ? e.message : 'failed') as RoomErrorKind;
  } finally {
    busy.value = false;
  }
}
async function joinRoom() {
  failure.value = undefined;
  busy.value = true;
  try {
    const code = joinCode.value.trim().toUpperCase();
    if (await roomExists(code)) props.live.share(code);
    else failure.value = 'notFound';
  } catch {
    failure.value = 'offline';
  } finally {
    busy.value = false;
  }
}
const siteLink = computed(() => (props.site ? `${props.site}/log-analysis?tab=room&code=${props.live.shareCode.value}` : ''));
const statusType = computed(() => ({ open: 'success', connecting: 'warning', reconnecting: 'warning', closed: 'default' })[props.live.shareStatus.value ?? 'closed'] as 'success' | 'warning' | 'default');
</script>

<template>
  <div class="log-card">
    <h3>{{ $t('live.share.title') }}</h3>
    <p class="log-note">{{ $t('live.share.intro') }}</p>
    <n-alert v-if="state !== 'ready'" :type="state === 'checking' ? 'info' : 'warning'" :show-icon="false">{{ $t(unavailable) }}</n-alert>
    <template v-else>
      <div v-if="!live.shareCode.value" class="log-actions">
        <n-button type="primary" :loading="busy" @click="newRoom()">{{ $t('live.share.create') }}</n-button>
        <n-input v-model:value="joinCode" size="medium" maxlength="8" style="max-width: 160px" :placeholder="$t('live.share.code')" />
        <n-button :disabled="joinCode.trim().length !== 8" :loading="busy" @click="joinRoom()">{{ $t('live.share.join') }}</n-button>
      </div>
      <div v-else class="log-actions">
        <n-tag :type="statusType" round>{{ live.shareCode.value }} · {{ live.shareStatus.value ? $t(`room.status.${live.shareStatus.value}`) : '' }}</n-tag>
        <span class="log-note">{{ $t('live.share.backlog', { n: live.shareBacklog.value }) }}</span>
        <n-button v-if="teamView" size="small" @click="emit('view', live.shareCode.value)">{{ $t('live.share.view') }}</n-button>
        <a v-else-if="siteLink" :href="siteLink" target="_blank" rel="noopener">{{ $t('live.share.view') }}</a>
        <n-button size="small" @click="live.stopShare()">{{ $t('live.share.leave') }}</n-button>
      </div>
      <n-checkbox v-model:checked="hideTargets">{{ $t('live.share.hide') }}</n-checkbox>
      <n-alert v-if="failureText" type="error" :show-icon="false">{{ failureText }}</n-alert>
    </template>
  </div>
</template>
