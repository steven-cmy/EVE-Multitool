<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { useLiveSession } from './useLiveSession';
import { createRoom, relayAvailable, roomExists } from './relayApi';

const props = defineProps<{
  live: ReturnType<typeof useLiveSession>;
  /** 页面里有团队面板路由时显示站内链接（本机采集页没有）。 */
  teamLink?: boolean;
  /** 本机采集页只能给出站点地址时，用它拼出团队面板链接。 */
  site?: string;
}>();
const { t } = useI18n();
const hideTargets = props.live.hideTargets;
const joinCode = ref('');
const shareMsg = ref('');
async function newRoom() {
  shareMsg.value = '';
  try {
    props.live.share((await createRoom()).code);
  } catch (e) {
    shareMsg.value = e instanceof Error && e.message === 'rate' ? t('live.share.rate') : t('live.share.failed');
  }
}
async function joinRoom() {
  shareMsg.value = '';
  const code = joinCode.value.trim().toUpperCase();
  if (await roomExists(code).catch(() => false)) props.live.share(code);
  else shareMsg.value = t('live.share.notFound');
}
const message = computed(() => shareMsg.value || (props.live.shareError.value ? t(`room.errors.${props.live.shareError.value}`) : ''));
const siteLink = computed(() => (props.site ? `${props.site}/log-room?code=${props.live.shareCode.value}` : ''));
</script>

<template>
  <template v-if="relayAvailable()">
    <h2>{{ $t('live.share.title') }}</h2>
    <p class="log-note">{{ $t('live.share.intro') }}</p>
    <div v-if="!live.shareCode.value" class="log-fit">
      <button type="button" @click="newRoom()">{{ $t('live.share.create') }}</button>
      <input v-model="joinCode" maxlength="8" size="10" :placeholder="$t('live.share.code')" autocomplete="off" />
      <button type="button" :disabled="joinCode.trim().length !== 8" @click="joinRoom()">{{ $t('live.share.join') }}</button>
    </div>
    <div v-else class="log-fit">
      <span>{{ $t('live.share.in', { code: live.shareCode.value, status: live.shareStatus.value ? $t(`room.status.${live.shareStatus.value}`) : '', backlog: live.shareBacklog.value }) }}</span>
      <RouterLink v-if="teamLink" :to="{ name: 'log-room', query: { code: live.shareCode.value } }">{{ $t('live.share.view') }}</RouterLink>
      <a v-else-if="siteLink" :href="siteLink" target="_blank" rel="noopener">{{ $t('live.share.view') }}</a>
      <button type="button" @click="live.stopShare()">{{ $t('live.share.leave') }}</button>
    </div>
    <label class="log-note"><input v-model="hideTargets" type="checkbox" /> {{ $t('live.share.hide') }}</label>
    <p v-if="message" class="log-note" role="alert">{{ message }}</p>
  </template>
</template>
