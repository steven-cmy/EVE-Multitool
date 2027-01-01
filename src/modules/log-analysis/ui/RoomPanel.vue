<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { backendBase } from '@/core/backend';
import LogCurves from './LogCurves.vue';
import DryAlerts from './DryAlerts.vue';
import { seriesFromRoom, type DryWarning, type RoomPoint } from '../domain/energy';
import { RelayViewer, emptyRoom, roomSocketUrl, type LinkStatus, type RoomState, type WsLike } from '../domain/relayClient';
import { ROOM_CODE_RE } from '../domain/relayProtocol';
import { closeRoom, hostTokenOf, kickMember, relayState } from './relayApi';

const route = useRoute();
const code = ref(String(route.query.code ?? '').toUpperCase());
const state = ref<RoomState>(emptyRoom());
const status = ref<LinkStatus | undefined>();
const error = ref<string | undefined>();
const every = ref(1);
const teamOnly = ref(false);
let viewer: RelayViewer | undefined;

const relay = computed(() => relayState());
const unavailable = computed(() => ({ none: 'room.noBackend', checking: 'room.relay.checking', offline: 'room.relay.offline', disabled: 'room.relay.disabled', ready: '' })[relay.value]);
const valid = computed(() => ROOM_CODE_RE.test(code.value));
const isHost = computed(() => !!hostTokenOf(code.value));
const members = computed(() => [...state.value.members.values()].sort((a, b) => b.dps[1] - a.dps[1]));
const fmt = (n: number) => Math.round(n).toLocaleString();
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const clock = (sec: number) => new Date(sec * 1000).toISOString().slice(11, 19);
const statusType = computed(() => ({ open: 'success', connecting: 'warning', reconnecting: 'warning', closed: 'default' })[status.value ?? 'closed'] as 'success' | 'warning' | 'default');

const CAP_KEYS = ['neutOut', 'nosOut', 'capOut', 'neutIn', 'nosIn', 'capIn'] as const;
const HISTORY = 1800;
/** 观看期间每条快照记一个点，用来画曲线（刷新页面后重新开始）。 */
const points = ref<RoomPoint[]>([]);
const seen = new Map<string, DryWarning>();
function record(s: RoomState) {
  if (!s.t) return;
  const last = points.value[points.value.length - 1];
  if (last && last.t >= s.t) return;
  const next = [...points.value, { t: s.t, dps: s.teamDps[0], hps: s.teamHps30, cap: s.teamCap }];
  points.value = next.length > HISTORY ? next.slice(next.length - HISTORY) : next;
  for (const d of s.dry) {
    seen.set(`${d.char}|${d.type}|${d.other}|${d.start}`, { char: d.char, type: d.type, other: d.other, start: d.start * 1000, end: d.end * 1000, cycles: d.cycles, perCycle: d.per, full: d.full, zero: d.per === 0 });
  }
  if (seen.size > 100) for (const k of [...seen.keys()].slice(0, seen.size - 100)) seen.delete(k);
}
const series = computed(() => seriesFromRoom(points.value));
const dryAll = computed<DryWarning[]>(() => [...seen.values()].sort((a, b) => a.start - b.start));
const names = computed(() => Object.fromEntries([...state.value.members.values()].map((m) => [m.char, m.name])));
const hasCap = computed(() => members.value.some((m) => m.cap));
const unitKey = (k: string) => `log.curves.s.${k}`;
/** 目标表里按名字并上毁电/吸电（服务器只给名字，目标键是“名字 (舰船)”）。 */
const energyOf = (key: string) => state.value.energy.filter((e) => e.key === key || key.startsWith(`${e.key} (`)).reduce((a, e) => ({ neut: a.neut + e.neut, nos: a.nos + e.nos }), { neut: 0, nos: 0 });

function disconnect() {
  viewer?.stop();
  viewer = undefined;
  status.value = undefined;
}
function connect() {
  disconnect();
  if (!valid.value) return;
  state.value = emptyRoom();
  points.value = [];
  seen.clear();
  error.value = undefined;
  viewer = new RelayViewer(roomSocketUrl(backendBase(), code.value), {
    factory: (url) => new WebSocket(url) as unknown as WsLike,
    every: every.value,
    detail: teamOnly.value ? 'team' : 'members',
    onUpdate: (s) => {
      state.value = s;
      record(s);
    },
    onStatus: (s) => {
      status.value = s;
      error.value = viewer?.error;
    },
  });
}
watch(
  () => route.query.code,
  (c) => {
    if (typeof c === 'string' && c.toUpperCase() !== code.value) {
      code.value = c.toUpperCase();
      if (relay.value === 'ready') connect();
    }
  },
);
watch(relay, (r) => {
  if (r === 'ready' && valid.value && !viewer && route.query.code) connect();
});
if (relay.value === 'ready' && valid.value && route.query.code) connect();
onBeforeUnmount(disconnect);
</script>

<template>
  <div class="log-body">
    <p class="log-note">{{ $t('room.intro') }}</p>
    <n-alert v-if="relay !== 'ready'" :type="relay === 'checking' ? 'info' : 'warning'" :show-icon="false">{{ $t(unavailable) }}</n-alert>
    <template v-else>
      <div class="log-bar">
        <n-input v-model:value="code" maxlength="8" style="max-width: 170px" :placeholder="$t('room.code')" @keyup.enter="connect()" />
        <label class="log-field">
          <span>{{ $t('room.every') }}</span>
          <n-select v-model:value="every" size="small" style="width: 90px" :options="[{ label: '1 s', value: 1 }, { label: '2 s', value: 2 }, { label: '5 s', value: 5 }]" />
        </label>
        <n-checkbox v-model:checked="teamOnly">{{ $t('room.teamOnly') }}</n-checkbox>
        <n-button type="primary" :disabled="!valid" @click="connect()">{{ $t('room.join') }}</n-button>
        <n-button v-if="status" @click="disconnect()">{{ $t('live.stop') }}</n-button>
        <n-button v-if="isHost && status" type="error" ghost @click="closeRoom(code).then(disconnect)">{{ $t('room.close') }}</n-button>
      </div>
      <p v-if="code && !valid" class="log-note">{{ $t('room.badCode') }}</p>
      <div v-if="status" class="log-status">
        <n-tag :type="statusType" round>{{ code }} · {{ $t(`room.status.${status}`) }}</n-tag>
        <span v-if="state.t" class="log-note">{{ $t('live.updated', { time: clock(state.t) }) }}</span>
      </div>
      <n-alert v-if="error" type="error" :show-icon="false" class="log-gap">{{ $t(`room.errors.${error}`) }}</n-alert>

      <template v-if="state.t">
        <div class="log-summary">
          <div><strong>{{ state.count }}</strong><span>{{ $t('room.members') }}</span></div>
          <div><strong>{{ fmt(state.teamDps[1]) }}</strong><span>{{ $t('live.dps30') }}</span></div>
          <div><strong>{{ fmt(state.teamHps30) }}</strong><span>{{ $t('live.hps30') }}</span></div>
          <div><strong>{{ pct(state.focus) }}</strong><span>{{ $t('live.focus') }}</span></div>
        </div>
        <div v-if="members.length" class="log-scroll">
          <table class="log-table">
            <thead>
              <tr>
                <th>{{ $t('live.character') }}</th><th>{{ $t('live.dps10') }}</th><th>{{ $t('live.dps30') }}</th><th>{{ $t('live.dps60') }}</th>
                <th>{{ $t('live.hps30') }}</th><th>{{ $t('live.taken10') }}</th><th>{{ $t('live.total') }}</th><th>{{ $t('room.idle') }}</th><th v-if="isHost" />
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in members" :key="m.char">
                <td>{{ m.name }}</td><td>{{ fmt(m.dps[0]) }}</td><td>{{ fmt(m.dps[1]) }}</td><td>{{ fmt(m.dps[2]) }}</td>
                <td>{{ fmt(m.hps30) }}</td><td>{{ fmt(m.taken10) }}</td><td>{{ fmt(m.dmgOut) }}</td><td>{{ m.idle }}</td>
                <td v-if="isHost"><n-button size="tiny" @click="kickMember(code, m.char)">{{ $t('room.kick') }}</n-button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <h3 class="log-section">
          {{ $t('log.curves.title') }}
          <HelpHint :label="$t('help.about')">{{ $t('room.curvesNote') }}</HelpHint>
        </h3>
        <LogCurves :series="series" :dry="dryAll" :omit="['dmgIn', 'repIn']" />

        <template v-if="hasCap || state.energy.length">
          <h3 class="log-section">{{ $t('log.energy.title') }}</h3>
          <div class="log-scroll">
            <table class="log-table">
              <thead>
                <tr><th>{{ $t('live.character') }}</th><th v-for="k in CAP_KEYS" :key="k">{{ $t(unitKey(k)) }} (GJ/s)</th></tr>
              </thead>
              <tbody>
                <tr v-for="m in members" :key="m.char"><td>{{ m.name }}</td><td v-for="(k, i) in CAP_KEYS" :key="k">{{ fmt(m.cap?.[i] ?? 0) }}</td></tr>
                <tr class="log-total"><td>{{ $t('log.summary.team') }}</td><td v-for="(k, i) in CAP_KEYS" :key="k">{{ fmt(state.teamCap[i] ?? 0) }}</td></tr>
              </tbody>
            </table>
          </div>
          <DryAlerts :warnings="dryAll" :names="names" live :now="state.t * 1000" :fixed="5" />
        </template>

        <template v-if="state.targets.length">
          <h3 class="log-section">{{ $t('live.targets') }}</h3>
          <div class="log-scroll">
            <table class="log-table">
              <thead>
                <tr><th>{{ $t('log.targets.target') }}</th><th>{{ $t('log.target.dmgOut') }}</th><th>{{ $t('log.target.neutOut') }}</th><th>{{ $t('log.target.nosOut') }}</th></tr>
              </thead>
              <tbody>
                <tr v-for="g in state.targets" :key="g.key"><td>{{ g.key }}</td><td>{{ fmt(g.damage) }}</td><td>{{ fmt(energyOf(g.key).neut) }}</td><td>{{ fmt(energyOf(g.key).nos) }}</td></tr>
              </tbody>
            </table>
          </div>
        </template>
        <template v-if="state.ctl.length">
          <h3 class="log-section">{{ $t('live.control') }}</h3>
          <div class="log-scroll">
            <table class="log-table">
              <tbody>
                <tr v-for="(c, i) in state.ctl.slice(0, 15)" :key="i">
                  <td>{{ $t(`log.control.${c.dir}`) }}</td><td>{{ $t(`log.control.${c.type}`) }}</td><td>{{ c.other }}</td><td>{{ clock(c.start) }}</td><td>{{ c.end - c.start }} s</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>
    </template>
    <p class="log-note">
      {{ $t('room.noteShort') }}
      <HelpHint :label="$t('help.about')">{{ $t('room.note') }}</HelpHint>
    </p>
  </div>
</template>
