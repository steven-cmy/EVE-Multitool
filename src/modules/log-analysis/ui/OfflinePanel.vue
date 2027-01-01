<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import LogTimeline from './LogTimeline.vue';
import LogCurves from './LogCurves.vue';
import DryAlerts from './DryAlerts.vue';
import GamelogsHint from './GamelogsHint.vue';
import TargetDetailTable from './TargetDetailTable.vue';
import { useFitDps } from './useFitDps';
import { useLogSession } from './useLogSession';
import type { Metrics } from '../domain/analysis';

const { t } = useI18n();
const s = useLogSession();
const fitDps = useFitDps();
const dragging = ref(false);
const picker = ref<HTMLInputElement | null>(null);

const fmt = (n: number) => Math.round(n).toLocaleString();
const when = (ms?: number) => (ms === undefined ? '—' : new Date(ms).toISOString().replace('T', ' ').slice(0, 19));
const sum3 = (r: { shield: number; armor: number; hull: number }) => r.shield + r.armor + r.hull;
const ewar = (m: Metrics) => m.ewarIn.scram + m.ewarIn.disrupt + m.ewarIn.ecm;
const missRate = (m: Metrics) => (m.hitsOut + m.missOut > 0 ? `${((m.missOut / (m.hitsOut + m.missOut)) * 100).toFixed(1)}%` : '—');

const onDrop = (e: DragEvent) => {
  dragging.value = false;
  void s.addFiles([...(e.dataTransfer?.files ?? [])]);
};
const onPick = (e: Event) => {
  const input = e.target as HTMLInputElement;
  void s.addFiles([...(input.files ?? [])]);
  input.value = '';
};

const rows = computed(() =>
  s.players.value
    .map((p) => ({ player: p, m: s.byPlayer.value.get(p.id) }))
    .filter((r): r is { player: (typeof r)['player']; m: Metrics } => !!r.m)
    .sort((a, b) => b.m.dmgOut - a.m.dmgOut),
);
const ENERGY_KEYS = ['neutOut', 'nosOut', 'capOut', 'neutIn', 'nosIn', 'capIn'] as const;
const hasData = computed(() => s.merged.value.characters.length > 0);
const paired = computed(() => s.pairing.value);
const ambiguous = computed(() => paired.value.paired.filter((p) => p.ambiguous).length);
const timelineLabel = computed(() => (s.timeline.value ? t('log.timeline.bucket', { n: s.timeline.value.bucketMs / 1000 }) : ''));
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
/** DPS 效率：实际平均 DPS ÷ 该玩家在日志里出现过的 30 秒峰值（没有配装时的估算上限）。 */
const efficiency = (m: Metrics, playerId: string) => {
  const r = fitDps.results[playerId];
  if (r?.status === 'ok' && r.theoretical.dps > 0) return `${pct(m.avgDps / r.theoretical.dps)} *`;
  return m.peakDps[30] > 0 ? pct(Math.min(1, m.avgDps / m.peakDps[30])) : '—';
};
const topTargets = computed(() => s.targets.value.slice(0, 15));
const topControl = computed(() => [...s.control.value].sort((a, b) => b.end - b.start - (a.end - a.start)).slice(0, 30));
const playerLabel = (id: string) => s.players.value.find((p) => p.id === id)?.label ?? id;
const scopes = computed(() => s.players.value.map((p) => ({ id: p.id, label: p.label, chars: p.characters })));
const names = computed(() => Object.fromEntries(s.merged.value.characters.map((c) => [c.key, c.name ?? c.key])));
const nameOf = (key: string) => s.merged.value.characters.find((c) => c.key === key)?.name ?? key;
</script>

<template>
  <div class="log-body">
      <p class="log-note">
        {{ $t('log.introShort') }}
        <HelpHint :label="$t('help.about')">{{ $t('log.intro') }}</HelpHint>
      </p>
      <p class="log-note">{{ $t('log.privacy') }}</p>

      <GamelogsHint />
      <div
        class="log-drop"
        :class="{ 'log-drop-on': dragging }"
        role="button"
        tabindex="0"
        @click="picker?.click()"
        @keyup.enter="picker?.click()"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        {{ $t('log.drop') }}
        <input ref="picker" type="file" accept=".txt" multiple hidden @change="onPick" />
      </div>
      <p v-if="s.progress.value" class="log-note">
        {{ $t('log.parsing', { name: s.progress.value.name, done: s.progress.value.done + 1, total: s.progress.value.total }) }}
      </p>
      <p v-for="name in s.failed.value" :key="name" class="log-warn">{{ $t('log.failed', { name }) }}</p>

      <template v-if="hasData">
        <div class="log-bar">
          <label class="log-field">
            <span>{{ $t('log.settings.gap') }}</span>
            <n-input-number v-model:value="s.gapSec.value" :min="1" :max="600" size="small" />
          </label>
          <HelpHint :label="$t('help.about')">{{ $t('log.settings.gapHint') }}</HelpHint>
          <n-button size="small" @click="s.clear">{{ $t('log.clear') }}</n-button>
        </div>

        <p v-if="s.merged.value.ignoredAnonymous" class="log-warn">{{ $t('log.notice.anonymous', { n: s.merged.value.ignoredAnonymous }) }}</p>
        <p v-if="s.merged.value.duplicateFiles.length" class="log-warn">{{ $t('log.notice.duplicates', { n: s.merged.value.duplicateFiles.length }) }}</p>
        <p v-if="s.merged.value.overlaps.length" class="log-warn">{{ $t('log.notice.overlaps', { n: s.merged.value.overlaps.length }) }}</p>
        <div v-if="s.unknownTotal.value" class="log-warn">
          {{ $t('log.notice.unknown', { n: s.unknownTotal.value }) }}
          <ul class="log-unknown">
            <li v-for="[k, n] in s.unknownLines.value.slice(0, 8)" :key="k">{{ n }} × {{ k }}</li>
          </ul>
        </div>

        <h2>{{ $t('log.summary.title') }}</h2>
        <p class="log-note">{{ $t('log.coverage.note') }}</p>
        <div class="log-scroll">
          <table class="log-table">
            <thead>
              <tr>
                <th>{{ $t('log.summary.player') }}</th>
                <th>{{ $t('log.summary.damage') }}</th>
                <th>{{ $t('log.summary.avgDps') }}</th>
                <th>{{ $t('log.summary.peak30') }}</th>
                <th>{{ $t('log.summary.efficiency') }}</th>
                <th>{{ $t('log.summary.missRate') }}</th>
                <th>{{ $t('log.summary.taken') }}</th>
                <th>{{ $t('log.summary.repOut') }}</th>
                <th>{{ $t('log.summary.repIn') }}</th>
                <th>{{ $t('log.summary.neutIn') }}</th>
                <th>{{ $t('log.summary.ewarIn') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.player.id">
                <td>{{ r.player.label }}<small v-if="r.player.characters.length > 1"> ×{{ r.player.characters.length }}</small></td>
                <td>{{ fmt(r.m.dmgOut) }}</td>
                <td>{{ fmt(r.m.avgDps) }}</td>
                <td>{{ fmt(r.m.peakDps[30]) }}</td>
                <td>{{ efficiency(r.m, r.player.id) }}</td>
                <td>{{ missRate(r.m) }}</td>
                <td>{{ fmt(r.m.dmgIn) }}</td>
                <td>{{ fmt(sum3(r.m.repOut)) }}</td>
                <td>{{ fmt(sum3(r.m.repIn)) }}</td>
                <td>{{ fmt(r.m.neutIn) }}</td>
                <td>{{ ewar(r.m) }}</td>
              </tr>
              <tr class="log-total">
                <td>{{ $t('log.summary.team') }}</td>
                <td>{{ fmt(s.team.value.dmgOut) }}</td>
                <td>{{ fmt(s.team.value.avgDps) }}</td>
                <td>{{ fmt(s.team.value.peakDps[30]) }}</td>
                <td>—</td>
                <td>{{ missRate(s.team.value) }}</td>
                <td>{{ fmt(s.team.value.dmgIn) }}</td>
                <td>{{ fmt(sum3(s.team.value.repOut)) }}</td>
                <td>{{ fmt(sum3(s.team.value.repIn)) }}</td>
                <td>{{ fmt(s.team.value.neutIn) }}</td>
                <td>{{ ewar(s.team.value) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="log-note">
          {{ $t('log.summary.efficiencyShort') }}
          <HelpHint :label="$t('help.calc')">{{ $t('log.summary.efficiencyNote') }}</HelpHint>
        </p>
        <div v-for="r in rows.filter((x) => fitDps.available.value(x.player))" :key="'fit-' + r.player.id" class="log-fit">
          <button type="button" :disabled="fitDps.results[r.player.id]?.status === 'loading'" @click="fitDps.calc(r.player)">
            {{ $t('log.fit.calc', { name: r.player.label }) }}
          </button>
          <template v-for="res in [fitDps.results[r.player.id]]" :key="res?.status ?? 'none'">
            <span v-if="res?.status === 'ok'">
              {{ $t('log.fit.result', { ship: res.shipName, dps: fmt(res.theoretical.dps), avg: fmt(r.m.avgDps) }) }}
            </span>
            <span v-else-if="res?.status === 'error'">
              {{ res.kind === 'rateLimited' ? $t('log.fit.rateLimited', { n: res.retryAfter ?? 60 }) : $t(`log.fit.${res.kind}`) }}
            </span>
          </template>
        </div>
        <p v-if="rows.some((x) => fitDps.available.value(x.player))" class="log-note">
          {{ $t('log.fit.short') }}
          <HelpHint :label="$t('help.calc')">{{ $t('log.fit.note') }}</HelpHint>
        </p>
        <p v-if="s.team.value.deflected" class="log-note">{{ $t('log.summary.deflected', { n: fmt(s.team.value.deflected) }) }}</p>

        <template v-if="s.timeline.value">
          <h2>{{ $t('log.timeline.title') }}</h2>
          <LogTimeline :series="s.timeline.value" :players="s.players.value" :taken-label="$t('log.timeline.taken')" :bucket-label="timelineLabel" />
        </template>

        <h2>{{ $t('log.curves.title') }}</h2>
        <LogCurves :bins="s.bins.value" :dry="s.dry.value" :scopes="scopes" />

        <h2>
          {{ $t('log.focus.title') }}
          <HelpHint :label="$t('help.calc')">{{ $t('log.focus.formula') }}</HelpHint>
        </h2>
        <ul class="log-list">
          <li>{{ $t('log.focus.overall') }}: <strong>{{ pct(s.focus.value.rate) }}</strong> <span v-if="s.focus.value.top">({{ s.focus.value.top }})</span></li>
          <li v-if="s.focusWindowed.value !== undefined">{{ $t('log.focus.windowed', { n: s.FOCUS_WINDOW_SEC }) }}: <strong>{{ pct(s.focusWindowed.value) }}</strong></li>
          <li>{{ $t('log.focus.targets', { n: s.focus.value.targets }) }}</li>
        </ul>

        <h2>{{ $t('log.targets.title') }}</h2>
        <div class="log-scroll">
          <table class="log-table">
            <thead>
              <tr>
                <th>{{ $t('log.targets.target') }}</th>
                <th>{{ $t('log.targets.damage') }}</th>
                <th>{{ $t('log.targets.share') }}</th>
                <th>{{ $t('log.targets.top') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="tg in topTargets" :key="tg.key">
                <td>{{ tg.key }}</td>
                <td>{{ fmt(tg.damage) }}</td>
                <td>{{ s.focus.value.total ? pct(tg.damage / s.focus.value.total) : '—' }}</td>
                <td>{{ [...tg.byPlayer].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, v]) => `${playerLabel(id)} ${fmt(v)}`).join(', ') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="s.targets.value.length > topTargets.length" class="log-note">{{ $t('log.targets.more', { n: s.targets.value.length - topTargets.length }) }}</p>

        <h2>{{ $t('log.target.title') }}</h2>
        <p class="log-note">{{ $t('log.target.note') }}</p>
        <TargetDetailTable :rows="s.targetDetails.value" :label="playerLabel" show-taken />

        <h2>
          {{ $t('log.energy.title') }}
          <HelpHint :label="$t('help.about')">{{ $t('log.energy.note') }}</HelpHint>
        </h2>
        <div class="log-scroll">
          <table class="log-table">
            <thead>
              <tr>
                <th>{{ $t('log.summary.player') }}</th>
                <th v-for="k in ENERGY_KEYS" :key="k">{{ $t(`log.curves.s.${k}`) }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in s.energyByPlayer.value" :key="r.player.id">
                <td>{{ r.player.label }}</td>
                <td v-for="k in ENERGY_KEYS" :key="k">{{ fmt(r.totals[k]) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <DryAlerts v-model:percent="s.dryPercent.value" :warnings="s.dry.value" :names="names" />

        <template v-if="s.control.value.length">
          <h2>{{ $t('log.control.title') }}</h2>
          <p class="log-note">
            {{ $t('log.control.short') }}
            <HelpHint :label="$t('help.calc')">{{ $t('log.control.note', { gap: s.CONTROL_GAP_SEC }) }}</HelpHint>
          </p>
          <div class="log-scroll">
            <table class="log-table">
              <thead>
                <tr>
                  <th>{{ $t('log.control.character') }}</th>
                  <th>{{ $t('log.control.direction') }}</th>
                  <th>{{ $t('log.control.type') }}</th>
                  <th>{{ $t('log.control.other') }}</th>
                  <th>{{ $t('log.control.start') }}</th>
                  <th>{{ $t('log.control.duration') }}</th>
                  <th>{{ $t('log.control.cycles') }}</th>
                  <th>{{ $t('log.control.energy') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(c, i) in topControl" :key="i">
                  <td>{{ nameOf(c.char) }}</td>
                  <td>{{ $t(`log.control.${c.dir}`) }}</td>
                  <td>{{ $t(`log.control.${c.type}`) }}</td>
                  <td>{{ c.other }}</td>
                  <td>{{ when(c.start) }}</td>
                  <td>{{ ((c.end - c.start) / 1000).toFixed(0) }}</td>
                  <td>{{ c.count }}</td>
                  <td>{{ c.gj ? fmt(c.gj) : '' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="s.control.value.length > topControl.length" class="log-note">{{ $t('log.control.more', { n: s.control.value.length - topControl.length }) }}</p>
        </template>

        <h2>{{ $t('log.pairing.title') }}</h2>
        <p v-if="s.merged.value.characters.length < 2" class="log-note">{{ $t('log.pairing.none') }}</p>
        <ul v-else class="log-list">
          <li>{{ $t('log.pairing.paired', { n: fmt(paired.paired.length) }) }}</li>
          <li>{{ $t('log.pairing.giverOnly', { n: fmt(paired.giverOnly.length) }) }}</li>
          <li>{{ $t('log.pairing.receiverOnly', { n: fmt(paired.receiverOnly.length) }) }}</li>
          <li v-if="paired.anomalies.length" class="log-warn">{{ $t('log.pairing.anomalies', { n: fmt(paired.anomalies.length) }) }}</li>
          <li v-if="ambiguous" class="log-warn">{{ $t('log.pairing.ambiguous', { n: fmt(ambiguous) }) }}</li>
          <li v-for="o in paired.offsets" :key="o.giver + o.receiver">
            {{ $t('log.pairing.offset', { receiver: nameOf(o.receiver), giver: nameOf(o.giver), sec: o.offsetMs / 1000 }) }}
          </li>
        </ul>

        <h2>
          {{ $t('log.players.title') }}
          <HelpHint :label="$t('help.about')">{{ $t('log.players.hint') }}</HelpHint>
        </h2>
        <div class="log-scroll">
          <table class="log-table">
            <thead>
              <tr>
                <th>{{ $t('log.coverage.character') }}</th>
                <th>{{ $t('log.players.title') }}</th>
                <th>{{ $t('log.coverage.files') }}</th>
                <th>{{ $t('log.coverage.from') }}</th>
                <th>{{ $t('log.coverage.to') }}</th>
                <th>{{ $t('log.coverage.events') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in s.merged.value.characters" :key="c.key">
                <td>{{ c.name ?? c.key }}</td>
                <td>
                  <select
                    class="log-select"
                    :value="s.groups.value[c.key] ?? c.key"
                    @change="s.assign(c.key, ($event.target as HTMLSelectElement).value)"
                  >
                    <option :value="c.key">{{ $t('log.players.own') }}</option>
                    <option v-for="o in s.merged.value.characters.filter((x) => x.key !== c.key)" :key="o.key" :value="o.key">{{ o.name ?? o.key }}</option>
                  </select>
                </td>
                <td>{{ c.files.length }}</td>
                <td>{{ when(c.start) }}</td>
                <td>{{ when(c.end) }}</td>
                <td>{{ fmt(c.events.length) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
  </div>
</template>
