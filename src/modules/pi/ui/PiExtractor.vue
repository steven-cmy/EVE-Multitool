<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { DECAY_FACTOR, NOISE_FACTOR, programSummary } from '@/modules/pi/domain/extractor';
import { piSetup } from '@/shared/planetary/setup';

const i18n = useI18n();
const setup = piSetup();
const input = computed(() => ({
  qtyPerCycle: setup.extractor.qty,
  cycleTimeSeconds: setup.extractor.cycleMinutes * 60,
  durationSeconds: setup.extractor.durationHours * 3600,
  heads: setup.extractor.heads,
}));
const result = computed(() => programSummary(input.value));
const num = (v: number, d = 0) => v.toLocaleString(i18n.locale.value, { maximumFractionDigits: d });

// 产量曲线：每个周期一根柱（高度按最大周期产量归一）
const bars = computed(() => {
  const list = result.value.perCycle;
  const max = Math.max(1, ...list);
  const width = 600 / Math.max(1, list.length);
  return list.map((v, i) => ({ x: i * width, w: Math.max(1, width - 1), h: (v / max) * 80, v }));
});
const rows = computed(() => {
  const list = result.value.perCycle;
  const pick = list.length <= 12 ? list.map((_, i) => i) : [0, 1, 2, 3, 4, Math.floor(list.length / 2), list.length - 3, list.length - 2, list.length - 1];
  return [...new Set(pick)].map((i) => ({ i, v: list[i]!, perHour: (list[i]! * 3600) / input.value.cycleTimeSeconds }));
});
</script>

<template>
  <section class="pi-ex">
    <p class="pi-note">
      {{ $t('help.about') }}
      <HelpHint :label="$t('help.about')">{{ $t('pi.extractor.intro') }}</HelpHint>
    </p>
    <div class="pi-form">
      <label class="pi-field">
        <span>{{ $t('pi.extractor.qty') }}</span>
        <n-input-number v-model:value="setup.extractor.qty" :min="1" :precision="0" size="small" />
      </label>
      <label class="pi-field">
        <span>{{ $t('pi.extractor.cycle') }}</span>
        <n-input-number v-model:value="setup.extractor.cycleMinutes" :min="1" :precision="0" size="small" />
      </label>
      <label class="pi-field">
        <span>{{ $t('pi.extractor.duration') }}</span>
        <n-input-number v-model:value="setup.extractor.durationHours" :min="0.5" :precision="1" size="small" />
      </label>
      <label class="pi-field">
        <span>{{ $t('pi.extractor.heads') }}</span>
        <n-input-number v-model:value="setup.extractor.heads" :min="1" :max="10" :precision="0" size="small" />
      </label>
    </div>

    <div class="pi-stats">
      <div class="pi-stat"><span>{{ $t('pi.extractor.cycles') }}</span><strong>{{ result.cycles }}</strong></div>
      <div class="pi-stat"><span>{{ $t('pi.extractor.total') }}</span><strong>{{ num(result.total) }}</strong></div>
      <div class="pi-stat">
        <span>{{ $t('pi.extractor.band') }}</span>
        <strong>{{ num(result.totalLow) }} – {{ num(result.totalHigh) }}</strong>
      </div>
      <div class="pi-stat"><span>{{ $t('pi.extractor.avgHour') }}</span><strong>{{ num(result.perHour) }}</strong></div>
      <div class="pi-stat"><span>{{ $t('pi.extractor.startHour') }}</span><strong>{{ num(result.startPerHour) }}</strong></div>
      <div class="pi-stat"><span>{{ $t('pi.extractor.endHour') }}</span><strong>{{ num(result.endPerHour) }}</strong></div>
    </div>

    <svg v-if="bars.length" class="pi-chart" viewBox="0 0 600 90" role="img" :aria-label="$t('pi.extractor.chart')" preserveAspectRatio="none">
      <rect v-for="(bar, i) in bars" :key="i" :x="bar.x" :y="85 - bar.h" :width="bar.w" :height="bar.h" fill="currentColor" opacity="0.7" />
    </svg>

    <div class="pi-table-wrap">
      <table class="pi-table">
        <thead>
          <tr><th>{{ $t('pi.extractor.cycleNo') }}</th><th class="num">{{ $t('pi.extractor.yield') }}</th><th class="num">{{ $t('pi.extractor.perHour') }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.i">
            <td>{{ row.i + 1 }}</td><td class="num">{{ num(row.v) }}</td><td class="num">{{ num(row.perHour) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="pi-verify">
      <h3>
        {{ $t('pi.extractor.verifyTitle') }}
        <HelpHint :label="$t('help.calc')">{{ $t('pi.extractor.formula') }}</HelpHint>
      </h3>
      <ul>
        <li><n-tag size="tiny" type="success" :bordered="false">{{ $t('pi.verified.yes') }}</n-tag> {{ $t('pi.extractor.v1', { decay: DECAY_FACTOR, noise: NOISE_FACTOR }) }}</li>
        <li><n-tag size="tiny" type="success" :bordered="false">{{ $t('pi.verified.yes') }}</n-tag> {{ $t('pi.extractor.v2') }}</li>
        <li><n-tag size="tiny" type="warning" :bordered="false">{{ $t('pi.verified.no') }}</n-tag> {{ $t('pi.extractor.v3') }}</li>
        <li><n-tag size="tiny" type="warning" :bordered="false">{{ $t('pi.estimate') }}</n-tag> {{ $t('pi.extractor.v4') }}</li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.pi-ex {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-width: 0;
}
.pi-form {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s4);
}
.pi-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
  min-width: 150px;
}
.pi-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.pi-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: var(--s3);
}
.pi-stat {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
.pi-stat strong {
  color: var(--text);
}
.pi-chart {
  width: 100%;
  height: 90px;
  color: var(--accent, #4a90d9);
}
.pi-table-wrap {
  overflow-x: auto;
  max-width: 100%;
}
.pi-table {
  border-collapse: collapse;
  min-width: 320px;
  font-size: var(--t-sm);
}
.pi-table th,
.pi-table td {
  padding: var(--s2) var(--s3);
  text-align: left;
  border-bottom: 1px solid var(--line);
}
.pi-table .num {
  text-align: right;
}
.pi-verify h3 {
  margin: 0 0 var(--s2);
  font-size: var(--t-md, 1rem);
}
.pi-verify ul {
  margin: 0;
  padding-left: 1.2em;
  font-size: var(--t-sm);
  display: flex;
  flex-direction: column;
  gap: var(--s1);
}
</style>
