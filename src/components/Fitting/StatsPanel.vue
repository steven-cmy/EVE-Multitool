<template>
  <div class="stats-panel">
    <section v-for="group in groups" :key="group.key" class="stats-group">
      <button class="stats-group-head" type="button" @click="toggle(group.key)">
        <span class="stats-group-title">{{ group.title }}</span>
        <span class="stats-group-summary num">{{ group.summary }}</span>
        <span class="stats-chevron" :class="{ 'is-open': open[group.key] }">▾</span>
      </button>

      <div v-show="open[group.key]" class="stats-group-body">
        <div v-for="row in group.rows" :key="row.key" class="stats-row">
          <span class="stats-label">{{ row.label }}</span>
          <span class="stats-value num">{{ row.value }}</span>
        </div>

        <div v-for="block in group.resistBlocks" :key="block.key" class="stats-resists">
          <div v-for="res in block.items" :key="res.key" class="stats-resist">
            <span class="stats-resist-label">{{ res.label }}</span>
            <span class="stats-resist-bar"><i :style="{ width: res.width }" :class="`is-${res.key}`"></i></span>
            <span class="stats-resist-value num">{{ res.text }}</span>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FitStats } from '@/tools/fitting/engine/esf';
import { formatStat, resistance } from '@/tools/fitting/format';

const props = defineProps<{ stats: FitStats }>();

const i18n = useI18n();

const open = reactive<Record<string, boolean>>({
  capacitor: true,
  attack: true,
  defense: true,
  locking: true,
  navigation: true,
  drones: true,
});

const toggle = (key: string) => {
  open[key] = !open[key];
};

const DAMAGE_TYPES = [
  { key: 'em', label: 'EM' },
  { key: 'thermal', label: 'TH' },
  { key: 'kinetic', label: 'KIN' },
  { key: 'explosive', label: 'EXP' },
] as const;

const resistItems = (layer: 'shield' | 'armor' | 'hull') =>
  DAMAGE_TYPES.map((damage) => {
    const value = resistance(props.stats.resonance[layer][damage.key]);
    return {
      key: damage.key,
      label: damage.label,
      width: `${Math.round(value * 100)}%`,
      text: formatStat(value, 'percent'),
    };
  });

const groups = computed(() => {
  const stats = props.stats;
  const stable = stats.capacitor.stable > 99.9;
  const totalDps = stats.weaponDps + stats.droneDps;

  return [
    {
      key: 'capacitor',
      title: i18n.t('fitting.panel.capacitor'),
      summary: stable
        ? i18n.t('fitting.rows.capStable', {
            percent: formatStat(stats.capacitor.stable / 100, 'percent').replace('%', ''),
          })
        : i18n.t('fitting.rows.capDepletes', {
            seconds: formatStat(stats.capacitor.depletesIn, 'integer'),
          }),
      rows: [
        {
          key: 'capacity',
          label: i18n.t('fitting.panel.capacity'),
          value: `${formatStat(stats.capacitor.capacity, 'number')} GJ`,
        },
        {
          key: 'recharge',
          label: i18n.t('fitting.panel.recharge'),
          value: formatStat(stats.capacitor.rechargeRate / 1000, 'time'),
        },
        {
          key: 'delta',
          label: i18n.t('fitting.panel.delta'),
          value: `${formatStat(stats.capacitor.delta, 'number')} GJ/s`,
        },
      ],
      resistBlocks: [],
    },
    {
      key: 'attack',
      title: i18n.t('fitting.panel.attack'),
      summary: `${formatStat(totalDps, 'integer')} DPS`,
      rows: [
        {
          key: 'weaponDps',
          label: i18n.t('fitting.rows.weaponDps'),
          value: formatStat(stats.weaponDps, 'number'),
        },
        {
          key: 'droneDps',
          label: i18n.t('fitting.rows.droneDps'),
          value: formatStat(stats.droneDps, 'number'),
        },
        {
          key: 'volley',
          label: i18n.t('fitting.panel.volley'),
          value: formatStat(stats.weaponVolley, 'integer'),
        },
      ],
      resistBlocks: [],
    },
    {
      key: 'defense',
      title: i18n.t('fitting.panel.defense'),
      summary: formatStat(stats.ehp.total, 'hp'),
      rows: [
        {
          key: 'shieldHp',
          label: i18n.t('fitting.stats.shield'),
          value: formatStat(stats.shieldHp, 'hp'),
        },
        {
          key: 'armorHp',
          label: i18n.t('fitting.stats.armor'),
          value: formatStat(stats.armorHp, 'hp'),
        },
        {
          key: 'hullHp',
          label: i18n.t('fitting.stats.hull'),
          value: formatStat(stats.hullHp, 'hp'),
        },
        {
          key: 'shieldRepair',
          label: i18n.t('fitting.panel.shieldRepair'),
          value: formatStat(stats.repairs.shieldEffectiveRepairRate, 'rate'),
        },
        {
          key: 'armorRepair',
          label: i18n.t('fitting.panel.armorRepair'),
          value: formatStat(stats.repairs.armorEffectiveRepairRate, 'rate'),
        },
      ],
      resistBlocks: [
        { key: 'shield', items: resistItems('shield') },
        { key: 'armor', items: resistItems('armor') },
        { key: 'hull', items: resistItems('hull') },
      ],
    },
    {
      key: 'locking',
      title: i18n.t('fitting.panel.locking'),
      summary: formatStat(stats.maxTargetRange, 'distance'),
      rows: [
        {
          key: 'sensor',
          label: i18n.t('fitting.rows.sensor'),
          value: formatStat(stats.scanStrength, 'number'),
        },
        {
          key: 'scanRes',
          label: i18n.t('fitting.rows.scanRes'),
          value: `${formatStat(stats.scanResolution, 'integer')} mm`,
        },
        {
          key: 'signature',
          label: i18n.t('fitting.rows.signature'),
          value: formatStat(stats.signatureRadius, 'distance'),
        },
        {
          key: 'maxTargets',
          label: i18n.t('fitting.rows.maxTargets'),
          value: formatStat(stats.maxTargets, 'integer'),
        },
      ],
      resistBlocks: [],
    },
    {
      key: 'navigation',
      title: i18n.t('fitting.panel.navigation'),
      summary: formatStat(stats.maxSpeed, 'speed'),
      rows: [
        {
          key: 'mass',
          label: i18n.t('fitting.panel.mass'),
          value: `${formatStat(stats.mass / 1000, 'number')} t`,
        },
        {
          key: 'inertia',
          label: i18n.t('fitting.panel.inertia'),
          value: formatStat(stats.inertia, 'multiplier'),
        },
        {
          key: 'align',
          label: i18n.t('fitting.rows.align'),
          value: formatStat(stats.alignTime, 'time'),
        },
        {
          key: 'warp',
          label: i18n.t('fitting.panel.warp'),
          value: formatStat(stats.navigation.warpSpeed, 'multiplier'),
        },
      ],
      resistBlocks: [],
    },
    {
      key: 'drones',
      title: i18n.t('fitting.drones'),
      summary: `${formatStat(stats.droneDps, 'number')} DPS`,
      rows: [
        {
          key: 'bandwidth',
          label: i18n.t('fitting.panel.bandwidth'),
          value: `${formatStat(stats.drones.bandwidthUsed, 'number')} / ${formatStat(stats.drones.bandwidth, 'number')} Mbit/s`,
        },
        {
          key: 'bay',
          label: i18n.t('fitting.panel.bay'),
          value: `${formatStat(stats.drones.bayCapacity, 'number')} m³`,
        },
        {
          key: 'active',
          label: i18n.t('fitting.panel.active'),
          value: formatStat(stats.drones.active, 'integer'),
        },
      ],
      resistBlocks: [],
    },
  ];
});
</script>

<style scoped>
.stats-panel {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}

.stats-group {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
}

.stats-group-head {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  width: 100%;
  padding: var(--s3) var(--s4);
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.stats-group-title {
  font-size: var(--t-sm);
  color: var(--muted);
}

.stats-group-summary {
  margin-left: auto;
  color: var(--text);
  font-size: var(--t-md);
}

.stats-chevron {
  color: var(--muted);
  transition: transform 0.15s ease;
}

.stats-chevron.is-open {
  transform: rotate(180deg);
}

.stats-group-body {
  padding: 0 var(--s4) var(--s3);
}

.stats-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s3);
  padding: var(--s1) 0;
  border-top: 1px solid var(--line-soft);
}

.stats-label {
  font-size: var(--t-sm);
  color: var(--muted);
}

.stats-value {
  color: var(--text);
}

.stats-resists {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  padding: var(--s2) 0;
  border-top: 1px solid var(--line-soft);
}

.stats-resist {
  display: grid;
  grid-template-columns: 42px 1fr 48px;
  align-items: center;
  gap: var(--s2);
  font-size: var(--t-xs);
}

.stats-resist-label {
  color: var(--muted);
}

.stats-resist-bar {
  height: 6px;
  border-radius: 999px;
  background: var(--line-soft);
  overflow: hidden;
}

.stats-resist-bar i {
  display: block;
  height: 100%;
  background: var(--accent);
}

.stats-resist-bar i.is-em {
  background: #6ab0f3;
}

.stats-resist-bar i.is-thermal {
  background: #d76a6a;
}

.stats-resist-bar i.is-kinetic {
  background: #9aa7b0;
}

.stats-resist-bar i.is-explosive {
  background: #d7a34a;
}

.stats-resist-value {
  color: var(--text-soft);
  text-align: right;
}
</style>
