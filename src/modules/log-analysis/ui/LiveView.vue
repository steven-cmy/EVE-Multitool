<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { computed, ref } from 'vue';
import { useLiveSession } from './useLiveSession';
import { createRoom, relayAvailable, roomExists } from './relayApi';

const { t } = useI18n();
const live = useLiveSession();
const fmt = (n: number) => Math.round(n).toLocaleString();
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const joinCode = ref('');
const shareMsg = ref('');
async function newRoom() {
  shareMsg.value = '';
  try {
    live.share((await createRoom()).code);
  } catch (e) {
    shareMsg.value = e instanceof Error && e.message === 'rate' ? t('live.share.rate') : t('live.share.failed');
  }
}
async function joinRoom() {
  shareMsg.value = '';
  const code = joinCode.value.trim().toUpperCase();
  if (await roomExists(code).catch(() => false)) live.share(code);
  else shareMsg.value = t('live.share.notFound');
}
const shareMsgOrError = computed(() => shareMsg.value || (live.shareError.value ? t(`room.errors.${live.shareError.value}`) : ''));
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 19);
</script>

<template>
  <section class="panel">
    <header class="panel-head">
      <h1>{{ $t('live.title') }}</h1>
      <RouterLink :to="{ name: 'log-analysis' }">{{ $t('live.toOffline') }}</RouterLink>
    </header>
    <div class="panel-body log-body">
      <p class="log-note">{{ $t('live.intro') }}</p>
      <p class="log-note">{{ $t('live.privacy') }}</p>
      <p v-if="!live.supported" class="log-note" role="alert">{{ $t('live.unsupported') }}</p>
      <div v-else class="log-fit">
        <button v-if="!live.running.value" type="button" @click="live.start()">{{ $t('live.pick') }}</button>
        <button v-else type="button" @click="live.stop()">{{ $t('live.stop') }}</button>
        <span v-if="live.running.value">{{ $t('live.following', { folder: live.folder.value }) }}</span>
      </div>
      <p v-if="live.error.value" class="log-note" role="alert">{{ live.error.value }}</p>

      <template v-if="live.running.value && relayAvailable()">
        <h2>{{ $t('live.share.title') }}</h2>
        <p class="log-note">{{ $t('live.share.intro') }}</p>
        <div v-if="!live.shareCode.value" class="log-fit">
          <button type="button" @click="newRoom()">{{ $t('live.share.create') }}</button>
          <input v-model="joinCode" maxlength="8" size="10" :placeholder="$t('live.share.code')" autocomplete="off" />
          <button type="button" :disabled="joinCode.trim().length !== 8" @click="joinRoom()">{{ $t('live.share.join') }}</button>
        </div>
        <div v-else class="log-fit">
          <span>{{ $t('live.share.in', { code: live.shareCode.value, status: live.shareStatus.value ? $t(`room.status.${live.shareStatus.value}`) : '', backlog: live.shareBacklog.value }) }}</span>
          <RouterLink :to="{ name: 'log-room', query: { code: live.shareCode.value } }">{{ $t('live.share.view') }}</RouterLink>
          <button type="button" @click="live.stopShare()">{{ $t('live.share.leave') }}</button>
        </div>
        <label class="log-note"><input v-model="live.hideTargets.value" type="checkbox" /> {{ $t('live.share.hide') }}</label>
        <p v-if="shareMsgOrError" class="log-note" role="alert">{{ shareMsgOrError }}</p>
      </template>

      <template v-if="live.snapshot.value">
        <p class="log-note">{{ $t('live.updated', { time: clock(live.snapshot.value.at) }) }}</p>
        <p v-if="live.snapshot.value.rows.length === 0" class="log-note">{{ $t('live.waiting') }}</p>
        <div v-else class="log-scroll">
          <table class="log-table">
            <thead>
              <tr>
                <th>{{ $t('live.character') }}</th>
                <th>{{ $t('live.dps10') }}</th>
                <th>{{ $t('live.dps30') }}</th>
                <th>{{ $t('live.dps60') }}</th>
                <th>{{ $t('live.hps30') }}</th>
                <th>{{ $t('live.taken10') }}</th>
                <th>{{ $t('live.total') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in live.snapshot.value.rows" :key="r.char">
                <td>{{ r.name }}</td>
                <td>{{ fmt(r.dps[10]) }}</td>
                <td>{{ fmt(r.dps[30]) }}</td>
                <td>{{ fmt(r.dps[60]) }}</td>
                <td>{{ fmt(r.hps30) }}</td>
                <td>{{ fmt(r.taken10) }}</td>
                <td>{{ fmt(r.dmgOut) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <template v-if="live.snapshot.value.targets.length">
          <h2>{{ $t('live.targets') }} — {{ $t('live.focus') }}: {{ pct(live.snapshot.value.focus) }}</h2>
          <div class="log-scroll">
            <table class="log-table">
              <tbody>
                <tr v-for="g in live.snapshot.value.targets" :key="g.key">
                  <td>{{ g.key }}</td>
                  <td>{{ fmt(g.damage) }}</td>
                  <td>{{ pct(g.share) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>

        <template v-if="live.snapshot.value.control.length">
          <h2>{{ $t('live.control') }}</h2>
          <div class="log-scroll">
            <table class="log-table">
              <tbody>
                <tr v-for="(c, i) in live.snapshot.value.control" :key="i">
                  <td>{{ $t(`log.control.${c.dir}`) }}</td>
                  <td>{{ $t(`log.control.${c.type}`) }}</td>
                  <td>{{ c.other }}</td>
                  <td>{{ clock(c.start) }}</td>
                  <td>{{ ((c.end - c.start) / 1000).toFixed(0) }} s</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>
      <p class="log-note">{{ t('live.note') }}</p>
    </div>
  </section>
</template>
