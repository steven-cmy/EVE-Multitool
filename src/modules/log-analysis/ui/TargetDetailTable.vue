<script setup lang="ts">
import { ref } from 'vue';
import type { TargetDetail } from '../domain/targetDetail';

/** 每个目标的分别统计；点一行展开各玩家的贡献与点住的时刻。 */
const props = defineProps<{ rows: TargetDetail[]; label: (id: string) => string; limit?: number; showTaken?: boolean }>();
const open = ref(new Set<string>());
const fmt = (n: number) => Math.round(n).toLocaleString();
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 19);
const toggle = (k: string) => {
  const n = new Set(open.value);
  if (n.has(k)) n.delete(k);
  else n.add(k);
  open.value = n;
};
const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]);
const shown = () => props.rows.slice(0, props.limit ?? 30);
const pinText = (p: { start: number; end: number; type: string }) => `${clock(p.start)}–${clock(p.end)}`;
</script>

<template>
  <div class="log-scroll">
    <table class="log-table">
      <thead>
        <tr>
          <th>{{ $t('log.targets.target') }}</th>
          <th>{{ $t('log.target.dmgOut') }}</th>
          <th v-if="showTaken">{{ $t('log.target.dmgIn') }}</th>
          <th>{{ $t('log.target.neutOut') }}</th>
          <th>{{ $t('log.target.nosOut') }}</th>
          <th>{{ $t('log.target.drained') }}</th>
          <th>{{ $t('log.target.pinned') }}</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="d in shown()" :key="d.key">
          <tr class="log-expand" @click="toggle(d.key)">
            <td>{{ open.has(d.key) ? '▾' : '▸' }} {{ d.key }}</td>
            <td>{{ fmt(d.dmgOut) }}</td>
            <td v-if="showTaken">{{ fmt(d.dmgIn) }}</td>
            <td>{{ fmt(d.neutOut) }}</td>
            <td>{{ fmt(d.nosOut) }}</td>
            <td>{{ fmt(d.neutIn + d.nosIn) }}</td>
            <td>{{ d.pinned.length + d.pinnedByOthers.length || '—' }}</td>
          </tr>
          <tr v-if="open.has(d.key)" class="log-detail">
            <td :colspan="showTaken ? 7 : 6">
              <div v-if="d.dmgOutBy.size">{{ $t('log.target.byPlayer') }}: {{ top(d.dmgOutBy).map(([id, v]) => `${label(id)} ${fmt(v)}`).join(' · ') }}</div>
              <div v-if="showTaken && d.dmgInBy.size">{{ $t('log.target.hitWho') }}: {{ top(d.dmgInBy).map(([id, v]) => `${label(id)} ${fmt(v)}`).join(' · ') }}</div>
              <div v-if="d.neutIn || d.nosIn">{{ $t('log.target.drainedDetail', { neut: fmt(d.neutIn), nos: fmt(d.nosIn) }) }}</div>
              <div v-if="d.ecmOut || d.ecmIn">{{ $t('log.target.ecm', { out: d.ecmOut, inn: d.ecmIn }) }}</div>
              <div v-if="d.pinned.length">{{ $t('log.target.pinnedAt') }}: {{ d.pinned.map((p) => `${$t(`log.control.${p.type}`)} ${pinText(p)}`).join(' · ') }}</div>
              <div v-if="d.pinnedByOthers.length">{{ $t('log.target.pinnedOthers') }}: {{ d.pinnedByOthers.map((p) => `${p.by} ${$t(`log.control.${p.type}`)} ${pinText(p)}`).join(' · ') }}</div>
              <div v-if="d.pinnedBy.length">{{ $t('log.target.pinnedBy') }}: {{ d.pinnedBy.map((p) => `${$t(`log.control.${p.type}`)} ${pinText(p)}`).join(' · ') }}</div>
              <div>{{ $t('log.target.seen', { from: clock(d.first), to: clock(d.last) }) }}</div>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>
