<script setup lang="ts">
import { onMounted } from 'vue';
import { darkTheme } from 'naive-ui';
import { probeBackend, setBackendBase } from '@/core/backend';
import ShareBox from '../ui/ShareBox.vue';
import { useLiveSession } from '../ui/useLiveSession';

interface PageMeta {
  token?: string;
  backend?: string | null;
  site?: string | null;
}
const meta: PageMeta = (() => {
  try {
    return JSON.parse(document.querySelector('meta[name="eve-helper"]')?.getAttribute('content') || '{}') as PageMeta;
  } catch {
    return {};
  }
})();
setBackendBase(meta.backend ?? '');
void probeBackend();
const live = useLiveSession();
const fmt = (n: number) => Math.round(n).toLocaleString();
onMounted(() => {
  if (meta.token && location.port) {
    live.setPairing({ port: Number(location.port), token: meta.token });
    live.startHelper();
  }
});
</script>

<template>
  <n-config-provider :theme="darkTheme">
  <main class="capture">
    <h1>{{ $t('capture.title') }}</h1>
    <p>{{ $t('capture.intro') }}</p>
    <p v-if="!meta.token" role="alert">{{ $t('capture.noToken') }}</p>
    <p v-else>{{ $t('live.helper.following', { status: live.helperStatus.value ? $t(`room.status.${live.helperStatus.value}`) : '', version: live.helperVersion.value }) }}</p>
    <p v-if="live.helperStatus.value === 'reconnecting'" role="alert">{{ $t('capture.lost') }}</p>
    <p v-if="live.helperGaps.value" role="alert">{{ $t('live.helper.gaps', { n: live.helperGaps.value }) }}</p>
    <p v-if="live.error.value" role="alert">{{ live.error.value }}</p>

    <p v-if="live.running.value && !meta.backend">{{ $t('capture.noBackend') }}</p>
    <ShareBox v-if="live.running.value" :live="live" :site="meta.site ?? undefined" />

    <template v-if="live.snapshot.value">
      <p v-if="live.snapshot.value.rows.length === 0">{{ $t('live.waiting') }}</p>
      <table v-else>
        <thead>
          <tr><th>{{ $t('live.character') }}</th><th>{{ $t('live.dps30') }}</th><th>{{ $t('live.total') }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in live.snapshot.value.rows" :key="r.char"><td>{{ r.name }}</td><td>{{ fmt(r.dps[30]) }}</td><td>{{ fmt(r.dmgOut) }}</td></tr>
        </tbody>
      </table>
    </template>
  </main>
  </n-config-provider>
</template>

<style>
body { margin: 0; background: #05080b; color: #d7e2ea; font: 15px/1.5 system-ui, sans-serif; }
.capture { max-width: 44rem; margin: 2rem auto; padding: 0 1rem; }
.capture h1 { font-size: 1.4rem; }
.capture h2 { font-size: 1.1rem; margin-top: 1.5rem; }
.capture table { border-collapse: collapse; width: 100%; }
.capture th, .capture td { text-align: left; padding: 0.25rem 0.6rem; border-bottom: 1px solid #ffffff22; }
.capture .log-card { border: 1px solid #ffffff22; border-radius: 6px; padding: 1rem; display: flex; flex-direction: column; gap: 0.7rem; margin: 1rem 0; }
.capture .log-card h3 { margin: 0; }
.capture .log-card p { margin: 0; }
.capture .log-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
.capture .log-note { opacity: 0.8; }
.capture a { color: #6cb8ff; }
</style>
