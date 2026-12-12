<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import ShareBox from './ShareBox.vue';
import { useLiveSession } from './useLiveSession';

const HELPER_RELEASES = 'https://github.com/steven-cmy/eve-multitool/releases';
const router = useRouter();
const live = useLiveSession();
const fmt = (n: number) => Math.round(n).toLocaleString();
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 19);
const rows = computed(() => live.snapshot.value?.rows ?? []);
const teamDps = computed(() => rows.value.reduce((a, r) => a + r.dps[30], 0));
const viewTeam = (code: string) => void router.replace({ query: { tab: 'room', code } });
const sourceText = computed(() => (live.source.value === 'helper' ? 'live.helper.following' : 'live.following'));
</script>

<template>
  <div class="log-body">
    <p class="log-note">{{ $t('live.intro') }}</p>

    <div v-if="!live.running.value" class="log-cards">
      <div class="log-card">
        <h3>{{ $t('live.source.folder.title') }}</h3>
        <p class="log-note">{{ $t('live.source.folder.desc') }}</p>
        <n-alert v-if="!live.supported" type="warning" :show-icon="false">{{ $t('live.unsupported') }}</n-alert>
        <div class="log-actions">
          <n-button type="primary" :disabled="!live.supported" @click="live.start()">{{ $t('live.pick') }}</n-button>
          <n-button v-if="live.supported && live.lastFolder.value" @click="live.resume()">{{ $t('live.source.resume', { name: live.lastFolder.value }) }}</n-button>
        </div>
      </div>
      <div class="log-card">
        <h3>{{ $t('live.source.helper.title') }}</h3>
        <p class="log-note">{{ live.pairing.value ? $t('live.helper.paired') : $t('live.helper.howto') }}</p>
        <div class="log-actions">
          <template v-if="live.pairing.value">
            <n-button type="primary" @click="live.startHelper()">{{ $t('live.helper.use') }}</n-button>
            <n-button quaternary @click="live.unpair()">{{ $t('live.helper.unpair') }}</n-button>
          </template>
          <a :href="HELPER_RELEASES" target="_blank" rel="noopener">{{ $t('live.helper.download') }}</a>
        </div>
      </div>
    </div>

    <div v-else class="log-status">
      <n-tag type="success" round>
        {{ $t(sourceText, { folder: live.folder.value, status: live.helperStatus.value ? $t(`room.status.${live.helperStatus.value}`) : '', version: live.helperVersion.value }) }}
      </n-tag>
      <n-button size="small" @click="live.stop()">{{ $t('live.stop') }}</n-button>
      <span v-if="live.snapshot.value" class="log-note">{{ $t('live.updated', { time: clock(live.snapshot.value.at) }) }}</span>
    </div>

    <n-alert v-if="live.source.value === 'helper' && live.helperStatus.value === 'reconnecting'" type="warning" :show-icon="false" class="log-gap">{{ $t('live.helper.lost') }}</n-alert>
    <n-alert v-if="live.helperGaps.value" type="warning" :show-icon="false" class="log-gap">{{ $t('live.helper.gaps', { n: live.helperGaps.value }) }}</n-alert>
    <n-alert v-if="live.error.value" type="error" :show-icon="false" class="log-gap">{{ live.error.value }}</n-alert>

    <ShareBox v-if="live.running.value" :live="live" team-view @view="viewTeam" />

    <template v-if="live.snapshot.value">
      <p v-if="rows.length === 0" class="log-note">{{ $t('live.waiting') }}</p>
      <template v-else>
        <div class="log-summary">
          <div><strong>{{ fmt(teamDps) }}</strong><span>{{ $t('live.dps30') }}</span></div>
          <div><strong>{{ pct(live.snapshot.value.focus) }}</strong><span>{{ $t('live.focus') }}</span></div>
          <div><strong>{{ rows.length }}</strong><span>{{ $t('live.character') }}</span></div>
        </div>
        <div class="log-scroll">
          <table class="log-table">
            <thead>
              <tr>
                <th>{{ $t('live.character') }}</th><th>{{ $t('live.dps10') }}</th><th>{{ $t('live.dps30') }}</th><th>{{ $t('live.dps60') }}</th>
                <th>{{ $t('live.hps30') }}</th><th>{{ $t('live.taken10') }}</th><th>{{ $t('live.total') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.char">
                <td>{{ r.name }}</td><td>{{ fmt(r.dps[10]) }}</td><td>{{ fmt(r.dps[30]) }}</td><td>{{ fmt(r.dps[60]) }}</td>
                <td>{{ fmt(r.hps30) }}</td><td>{{ fmt(r.taken10) }}</td><td>{{ fmt(r.dmgOut) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <template v-if="live.snapshot.value.targets.length">
        <h3 class="log-section">{{ $t('live.targets') }}</h3>
        <div class="log-scroll">
          <table class="log-table">
            <tbody>
              <tr v-for="g in live.snapshot.value.targets" :key="g.key"><td>{{ g.key }}</td><td>{{ fmt(g.damage) }}</td><td>{{ pct(g.share) }}</td></tr>
            </tbody>
          </table>
        </div>
      </template>

      <template v-if="live.snapshot.value.control.length">
        <h3 class="log-section">{{ $t('live.control') }}</h3>
        <div class="log-scroll">
          <table class="log-table">
            <tbody>
              <tr v-for="(c, i) in live.snapshot.value.control" :key="i">
                <td>{{ $t(`log.control.${c.dir}`) }}</td><td>{{ $t(`log.control.${c.type}`) }}</td><td>{{ c.other }}</td>
                <td>{{ clock(c.start) }}</td><td>{{ ((c.end - c.start) / 1000).toFixed(0) }} s</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>
    <p class="log-note">{{ $t('live.note') }}</p>
  </div>
</template>
