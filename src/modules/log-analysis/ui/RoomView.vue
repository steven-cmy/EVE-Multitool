<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useRoute } from 'vue-router';
import { backendBase } from '@/core/backend';
import { RelayViewer, emptyRoom, roomSocketUrl, type LinkStatus, type RoomState } from '../domain/relayClient';
import { ROOM_CODE_RE } from '../domain/relayProtocol';
import { closeRoom, hostTokenOf, kickMember, relayAvailable } from './relayApi';

const route = useRoute();
const code = ref(String(route.query.code ?? '').toUpperCase());
const state = ref<RoomState>(emptyRoom());
const status = ref<LinkStatus | undefined>();
const error = ref<string | undefined>();
const every = ref(1);
const teamOnly = ref(false);
let viewer: RelayViewer | undefined;

const valid = computed(() => ROOM_CODE_RE.test(code.value));
const isHost = computed(() => !!hostTokenOf(code.value));
const members = computed(() => [...state.value.members.values()].sort((a, b) => b.dps[1] - a.dps[1]));
const fmt = (n: number) => Math.round(n).toLocaleString();
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const clock = (sec: number) => new Date(sec * 1000).toISOString().slice(11, 19);

function connect() {
  disconnect();
  if (!valid.value) return;
  state.value = emptyRoom();
  error.value = undefined;
  viewer = new RelayViewer(roomSocketUrl(backendBase(), code.value), {
    factory: (url) => new WebSocket(url) as unknown as import('../domain/relayClient').WsLike,
    every: every.value,
    detail: teamOnly.value ? 'team' : 'members',
    onUpdate: (s) => (state.value = s),
    onStatus: (s) => {
      status.value = s;
      error.value = viewer?.error;
    },
  });
}
function disconnect() {
  viewer?.stop();
  viewer = undefined;
  status.value = undefined;
}
async function kick(char: string) {
  await kickMember(code.value, char);
}
async function close() {
  await closeRoom(code.value);
  disconnect();
}
onBeforeUnmount(disconnect);
if (valid.value && relayAvailable()) connect();
</script>

<template>
  <section class="panel">
    <header class="panel-head">
      <h1>{{ $t('room.title') }}</h1>
      <RouterLink :to="{ name: 'log-live' }">{{ $t('room.toLive') }}</RouterLink>
    </header>
    <div class="panel-body log-body">
      <p class="log-note">{{ $t('room.intro') }}</p>
      <p v-if="!relayAvailable()" class="log-note" role="alert">{{ $t('room.noBackend') }}</p>
      <template v-else>
        <div class="log-fit">
          <label>{{ $t('room.code') }} <input v-model="code" maxlength="8" size="10" autocomplete="off" /></label>
          <label>{{ $t('room.every') }}
            <select v-model.number="every"><option :value="1">1 s</option><option :value="2">2 s</option><option :value="5">5 s</option></select>
          </label>
          <label><input v-model="teamOnly" type="checkbox" /> {{ $t('room.teamOnly') }}</label>
          <button type="button" :disabled="!valid" @click="connect()">{{ $t('room.join') }}</button>
          <button v-if="status" type="button" @click="disconnect()">{{ $t('live.stop') }}</button>
          <button v-if="isHost && status" type="button" @click="close()">{{ $t('room.close') }}</button>
        </div>
        <p v-if="code && !valid" class="log-note">{{ $t('room.badCode') }}</p>
        <p v-if="status" class="log-note">{{ $t(`room.status.${status}`) }}</p>
        <p v-if="error" class="log-note" role="alert">{{ $t(`room.errors.${error}`) }}</p>

        <template v-if="state.t">
          <p class="log-note">
            {{ $t('room.team', { n: state.count, dps: fmt(state.teamDps[1]), hps: fmt(state.teamHps30), focus: pct(state.focus), time: clock(state.t) }) }}
          </p>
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
                  <td v-if="isHost"><button type="button" @click="kick(m.char)">{{ $t('room.kick') }}</button></td>
                </tr>
              </tbody>
            </table>
          </div>
          <template v-if="state.targets.length">
            <h2>{{ $t('live.targets') }}</h2>
            <div class="log-scroll">
              <table class="log-table">
                <tbody>
                  <tr v-for="g in state.targets" :key="g.key"><td>{{ g.key }}</td><td>{{ fmt(g.damage) }}</td></tr>
                </tbody>
              </table>
            </div>
          </template>
          <template v-if="state.ctl.length">
            <h2>{{ $t('live.control') }}</h2>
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
  </section>
</template>
