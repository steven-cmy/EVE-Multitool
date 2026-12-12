<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import LivePanel from './LivePanel.vue';
import OfflinePanel from './OfflinePanel.vue';
import RoomPanel from './RoomPanel.vue';
import './log.css';

type Tab = 'offline' | 'live' | 'room';
const route = useRoute();
const router = useRouter();
const tab = computed<Tab>(() => (route.query.tab === 'live' || route.query.tab === 'room' ? route.query.tab : 'offline'));
const setTab = (name: string) => {
  const query = { ...route.query };
  if (name === 'offline') delete query.tab;
  else query.tab = name;
  void router.replace({ query, hash: route.hash });
};
</script>

<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('log.kicker') }}</span>
      <h1>{{ $t('log.title') }}</h1>
    </header>
    <div class="panel-body">
      <n-tabs :value="tab" type="line" animated @update:value="setTab">
        <n-tab-pane name="offline" :tab="$t('log.tabs.offline')" display-directive="show:lazy"><OfflinePanel /></n-tab-pane>
        <n-tab-pane name="live" :tab="$t('log.tabs.live')" display-directive="show:lazy"><LivePanel /></n-tab-pane>
        <n-tab-pane name="room" :tab="$t('log.tabs.room')" display-directive="show:lazy"><RoomPanel /></n-tab-pane>
      </n-tabs>
    </div>
  </section>
</template>
