<template>
  <div class="gs-panel">
    <section v-for="group in groups" :key="group.key" class="gs-group">
      <button type="button" class="gs-head" @click="toggle(group.key)">
        <span class="gs-caret">▾</span>
        <span class="gs-title">{{ group.title }}</span>
        <span class="gs-summary" :class="{ 'is-bad': group.bad }">{{ group.summary }}</span>
      </button>

      <div v-show="open[group.key]" class="gs-body">
        <div v-for="row in group.rows" :key="row.key" class="gs-row">
          <span class="gs-ico" aria-hidden="true">{{ row.icon }}</span>
          <span class="gs-label">{{ row.label }}</span>
          <span class="gs-value" :class="{ 'is-bad': row.bad }">{{ row.value }}</span>
        </div>

        <div v-for="block in group.resists" :key="block.key" class="gs-resist-row">
          <span class="gs-ico" aria-hidden="true">{{ block.icon }}</span>
          <span class="gs-hp">{{ block.hp }}</span>
          <span
            v-for="res in block.pills"
            :key="res.key"
            class="gs-pill"
            :class="`is-${res.key}`"
          >{{ res.text }}</span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import { formatStat, resistance } from '@/modules/fitting/domain/format';

const props = defineProps<{ stats: FitStats }>();
const i18n = useI18n();

const open = reactive<Record<string, boolean>>({
  capacitor: true,
  offense: true,
  defense: true,
  targeting: true,
  navigation: true,
  drones: true,
});

const toggle = (key: string) => {
  open[key] = !open[key];
};

const clock = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '--:--:--';
  }
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((value) => String(value).padStart(2, '0')).join(':');
};

const DAMAGE = [
  { key: 'em', label: 'EM' },
  { key: 'thermal', label: 'TH' },
  { key: 'kinetic', label: 'KIN' },
  { key: 'explosive', label: 'EXP' },
] as const;

const pills = (layer: 'shield' | 'armor' | 'hull') =>
  DAMAGE.map((damage) => ({
    key: damage.key,
    text: formatStat(resistance(props.stats.resonance[layer][damage.key]), 'percent'),
  }));

const groups = computed(() => {
  const stats = props.stats;
  const stable = stats.capacitor.stable > 99.9;
  const totalDps = stats.weaponDps + stats.droneDps;
  const deltaPercent =
    stats.capacitor.capacity > 0
      ? (stats.capacitor.delta / stats.capacitor.capacity) * 100
      : 0;

  return [
    {
      key: 'capacitor',
      title: i18n.t('fitting.panel.capacitor'),
      summary: stable
        ? i18n.t('fitting.rows.capStable', {
            percent: formatStat(stats.capacitor.stable / 100, 'percent').replace('%', ''),
          })
        : `${i18n.t('fitting.game.depletes')} ${clock(stats.capacitor.depletesIn)}`,
      bad: !stable,
      rows: [
        {
          key: 'capacity',
          icon: '◉',
          label: i18n.t('fitting.panel.capacity'),
          value: `${formatStat(stats.capacitor.capacity, 'number')} GJ`,
          bad: false,
        },
        {
          key: 'delta',
          icon: '△',
          label: i18n.t('fitting.panel.delta'),
          value: `${formatStat(stats.capacitor.delta, 'number')} GJ/s (${deltaPercent.toFixed(1)}%)`,
          bad: stats.capacitor.delta < 0,
        },
        {
          key: 'recharge',
          icon: '↻',
          label: i18n.t('fitting.panel.recharge'),
          value: formatStat(stats.capacitor.rechargeRate / 1000, 'time'),
          bad: false,
        },
      ],
      resists: [],
    },
    {
      key: 'offense',
      title: i18n.t('fitting.panel.attack'),
      summary: `${formatStat(totalDps, 'integer')} dps`,
      bad: false,
      rows: [
        {
          key: 'weapon',
          icon: '➤',
          label: i18n.t('fitting.rows.weaponDps'),
          value: `${formatStat(stats.weaponDps, 'number')} dps`,
          bad: false,
        },
        {
          key: 'drone',
          icon: '✈',
          label: i18n.t('fitting.rows.droneDps'),
          value: `${formatStat(stats.droneDps, 'number')} dps`,
          bad: false,
        },
        {
          key: 'volley',
          icon: '⌁',
          label: i18n.t('fitting.panel.volley'),
          value: `${formatStat(stats.weaponVolley, 'integer')} HP`,
          bad: false,
        },
      ],
      resists: [],
    },
    {
      key: 'defense',
      title: i18n.t('fitting.panel.defense'),
      summary: `${formatStat(stats.ehp.total, 'number')} ehp`,
      bad: false,
      rows: [
        {
          key: 'armorRepair',
          icon: '✚',
          label: i18n.t('fitting.panel.armorRepair'),
          value: formatStat(stats.repairs.armorEffectiveRepairRate, 'rate'),
          bad: false,
        },
        {
          key: 'shieldRepair',
          icon: '✚',
          label: i18n.t('fitting.panel.shieldRepair'),
          value: formatStat(stats.repairs.shieldEffectiveRepairRate, 'rate'),
          bad: false,
        },
      ],
      resists: [
        { key: 'shield', icon: '◎', hp: `${formatStat(stats.shieldHp, 'number')} hp`, pills: pills('shield') },
        { key: 'armor', icon: '▣', hp: `${formatStat(stats.armorHp, 'number')} hp`, pills: pills('armor') },
        { key: 'hull', icon: '◈', hp: `${formatStat(stats.hullHp, 'number')} hp`, pills: pills('hull') },
      ],
    },
    {
      key: 'targeting',
      title: i18n.t('fitting.panel.locking'),
      summary: `${formatStat(stats.maxTargetRange / 1000, 'number')} km`,
      bad: false,
      rows: [
        {
          key: 'scanRes',
          icon: '⌖',
          label: i18n.t('fitting.rows.scanRes'),
          value: `${formatStat(stats.scanResolution, 'integer')} mm`,
          bad: false,
        },
        {
          key: 'signature',
          icon: '◌',
          label: i18n.t('fitting.rows.signature'),
          value: `${formatStat(stats.signatureRadius, 'integer')} m`,
          bad: false,
        },
        {
          key: 'targets',
          icon: '⊹',
          label: i18n.t('fitting.rows.maxTargets'),
          value: formatStat(stats.maxTargets, 'integer'),
          bad: false,
        },
        {
          key: 'sensor',
          icon: '◍',
          label: i18n.t('fitting.rows.sensor'),
          value: formatStat(stats.scanStrength, 'number'),
          bad: false,
        },
      ],
      resists: [],
    },
    {
      key: 'navigation',
      title: i18n.t('fitting.panel.navigation'),
      summary: `${formatStat(stats.maxSpeed, 'integer')} m/s`,
      bad: false,
      rows: [
        {
          key: 'mass',
          icon: '⚖',
          label: i18n.t('fitting.panel.mass'),
          value: `${formatStat(stats.mass / 1000, 'number')} t`,
          bad: false,
        },
        {
          key: 'inertia',
          icon: '◐',
          label: i18n.t('fitting.panel.inertia'),
          value: `${formatStat(stats.inertia, 'number')}x`,
          bad: false,
        },
        {
          key: 'warp',
          icon: '➤',
          label: i18n.t('fitting.panel.warp'),
          value: `${formatStat(stats.navigation.warpSpeed, 'number')} AU/s`,
          bad: false,
        },
        {
          key: 'align',
          icon: '↯',
          label: i18n.t('fitting.rows.align'),
          value: formatStat(stats.alignTime, 'time'),
          bad: false,
        },
      ],
      resists: [],
    },
    {
      key: 'drones',
      title: i18n.t('fitting.drones'),
      summary: `${formatStat(stats.droneDps, 'number')} dps`,
      bad: false,
      rows: [
        {
          key: 'bandwidth',
          icon: '≋',
          label: i18n.t('fitting.panel.bandwidth'),
          value: `${formatStat(stats.drones.bandwidthUsed, 'number')} / ${formatStat(stats.drones.bandwidth, 'number')} Mbit/s`,
          bad: false,
        },
        {
          key: 'bay',
          icon: '▤',
          label: i18n.t('fitting.panel.bay'),
          value: `${formatStat(stats.drones.bayCapacity, 'number')} m³`,
          bad: false,
        },
        {
          key: 'active',
          icon: '✦',
          label: i18n.t('fitting.panel.active'),
          value: formatStat(stats.drones.active, 'integer'),
          bad: false,
        },
      ],
      resists: [],
    },
  ];
});
</script>

<style scoped>
.gs-panel {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-family: var(--font-ui);
  font-size: var(--t-md);
}

.gs-group {
  background: rgba(8, 10, 12, 0.72);
  border: 1px solid rgba(70, 70, 70, 0.55);
}

.gs-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  background: linear-gradient(180deg, rgba(45, 48, 52, 0.5), rgba(20, 22, 25, 0.6));
  border: 0;
  color: #cfd6da;
  cursor: pointer;
  text-align: left;
}

.gs-caret {
  color: #9aa4a9;
  font-size: var(--t-sm);
}

.gs-title {
  letter-spacing: 0.06em;
  text-transform: capitalize;
}

.gs-summary {
  margin-left: auto;
  color: #d9e2e7;
}

.gs-summary.is-bad {
  color: #e0685f;
}

.gs-body {
  padding: 4px 8px 6px;
}

.gs-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 2px 0;
  border-top: 1px solid rgba(60, 62, 66, 0.35);
}

.gs-row:first-child {
  border-top: 0;
}

.gs-ico {
  width: 14px;
  color: #8fa0aa;
  text-align: center;
}

.gs-label {
  color: #aeb9c0;
}

.gs-value {
  margin-left: auto;
  color: #dbe6ec;
}

.gs-value.is-bad {
  color: #e0685f;
}

.gs-resist-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 0;
  border-top: 1px solid rgba(60, 62, 66, 0.35);
}

.gs-hp {
  color: #c9d4da;
  min-width: 58px;
}

.gs-pill {
  flex: 1;
  text-align: center;
  padding: 1px 0;
  color: #eef3f6;
  font-size: var(--t-md);
}

.gs-pill.is-em {
  background: rgba(60, 90, 150, 0.75);
}

.gs-pill.is-thermal {
  background: rgba(150, 60, 55, 0.75);
}

.gs-pill.is-kinetic {
  background: rgba(120, 120, 120, 0.55);
}

.gs-pill.is-explosive {
  background: rgba(150, 120, 50, 0.7);
}
</style>
