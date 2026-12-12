<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { backendBase } from '@/core/backend';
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

function disconnect() {
  viewer?.stop();
  viewer = undefined;
  status.value = undefined;
}
function connect() {
  disconnect();
  if (!valid.value) return;
  state.value = emptyRoom();
  error.value = undefined;
  viewer = new RelayViewer(roomSocketUrl(backendBase(), code.value), {
    factory: (url) => new WebSocket(url) as unknown as WsLike,
    every: every.value,
    detail: teamOnly.value ? 'team' : 'members',
    onUpdate: (s) => (state.value = s),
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
        <template v-if="state.targets.length">
          <h3 class="log-section">{{ $t('live.targets') }}</h3>
          <div class="log-scroll">
            <table class="log-table"><tbody><tr v-for="g in state.targets" :key="g.key"><td>{{ g.key }}</td><td>{{ fmt(g.damage) }}</td></tr></tbody></table>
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
    <p class="log-note">{{ $t('room.note') }}</p>
  </div>
</template>
