<template>
  <div class="stats-panel">
    <section v-for="group in groups" :key="group.key" class="stats-group">
      <div
        class="stats-group-head"
        role="button"
        tabindex="0"
        :aria-expanded="open[group.key]"
        @click="toggle(group.key)"
        @keydown.enter="toggle(group.key)"
      >
        <span class="stats-caret" :class="{ 'is-open': open[group.key] }" aria-hidden="true">▸</span>
        <span class="stats-group-title">{{ group.title }}</span>
        <n-select
          v-if="group.key === 'defense'"
          :value="damagePreset"
          :options="damageOptions"
          size="tiny"
          class="stats-head-preset"
          @click.stop
          @mousedown.stop
          @update:value="onDamagePreset"
        />
        <span
          class="stats-group-summary num"
          :class="{ 'is-danger': group.danger, 'is-success': group.success }"
        >
          {{ group.summary }}
        </span>
      </div>

      <div v-show="open[group.key]" class="stats-group-body">
        <!-- 防御：第一行是维修速度 + 四种伤害类型表头 -->
        <div v-if="group.key === 'defense'" class="stats-defense-head">
          <div class="stats-cell">
            <div class="stats-repair-controls">
              <n-dropdown trigger="click" :options="repairOptions" @select="onRepairLayer">
                <button type="button" class="stats-repair-label">
                  {{ i18n.t('fitting.panel.repair') }} · {{ repairLabel }} ▾
                </button>
              </n-dropdown>
              <button type="button" class="stats-repair-value num" @click="repairEhp = !repairEhp">
                {{ repairText }}
              </button>
            </div>
          </div>
          <div class="stats-resist-row stats-resist-legend" aria-hidden="true">
            <span v-for="damageType in DAMAGE_TYPES" :key="damageType.key" :class="`is-${damageType.key}`">
              {{ damageType.label }}
            </span>
          </div>
        </div>

        <n-popover
          v-if="group.key === 'defense'"
          :show="showCustomDamage"
          trigger="manual"
          placement="bottom-end"
          @update:show="(value: boolean) => (showCustomDamage = value)"
        >
          <template #trigger>
            <div class="stats-damage-profile">
              <span
                v-for="type in DAMAGE_TYPES"
                :key="type.key"
                class="stats-damage-segment"
                :class="`is-${type.key}`"
                :style="{ flexGrow: Math.max(0.02, damage[type.key] ?? 0), opacity: damagePreset === 'custom' ? 1 : 0.85 }"
                :title="`${i18n.t(`fitting.conditions.${type.key}`)} ${Math.round((damage[type.key] ?? 0) * 100)}%`"
              >
                {{ type.label }} {{ Math.round((damage[type.key] ?? 0) * 100) }}%
              </span>
            </div>
          </template>
          <div class="stats-damage-custom">
            <label v-for="type in DAMAGE_KEYS" :key="type" class="stats-damage-slider">
              <span>{{ i18n.t(`fitting.conditions.${type}`) }} {{ Math.round((damage[type] ?? 0) * 100) }}%</span>
              <n-slider
                :value="Math.round((damage[type] ?? 0) * 1000)"
                :min="0"
                :max="1000"
                :step="10"
                @update:value="(value: number) => setDamageShare(type, value / 10)"
              />
            </label>
            <n-button size="tiny" @click="showCustomDamage = false">
              {{ i18n.t('fitting.window.close') }}
            </n-button>
          </div>
        </n-popover>

        <template v-if="group.key === 'defense'">
          <div v-for="layer in layers" :key="layer.key" class="stats-layer">
            <div class="stats-cell">
              <span class="stats-label">{{ layer.label }}</span>
              <span class="stats-value num">{{ layer.hp }}</span>
              <span v-if="layer.extra" class="stats-extra num">{{ layer.extra }}</span>
            </div>
            <div class="stats-resist-row">
              <span
                v-for="res in layer.resists"
                :key="res.key"
                class="stats-resist num"
                :class="`is-${res.key}`"
                :style="{ '--fill': res.width }"
                :title="`${res.title}: ${res.text}`"
              >
                {{ res.text }}
              </span>
            </div>
          </div>
        </template>

        <div v-else class="stats-grid">
          <div v-for="row in group.rows" :key="row.key" class="stats-cell" :class="{ 'is-wide': row.wide }">
            <span class="stats-label">{{ row.label }}</span>
            <span class="stats-value num" :class="[{ 'is-danger': row.danger }, row.tone]">{{ row.value }}</span>
          </div>
        </div>

        <button
          v-if="group.key === 'drones'"
          type="button"
          class="stats-manage"
          @click="emit('manage-drones')"
        >
          {{ i18n.t('fitting.panel.manageDrones') }}
        </button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FitStats } from '@/tools/fitting/engine/esf';
import { useConditions } from '@/components/Fitting/useConditions';
import { resistance } from '@/tools/fitting/format';
import {
  capDeltaPercent,
  capacitorStatus,
  clock,
  distanceKm,
  fixedNumber,
  minutesSeconds,
  multiplier,
  seconds2,
  signedPercent,
  speedMs,
  wholeNumber,
} from '@/tools/fitting/gameFormat';

const props = defineProps<{ stats: FitStats }>();
const emit = defineEmits<{ 'manage-drones': [] }>();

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
  { key: 'kinetic', label: 'KI' },
  { key: 'explosive', label: 'EX' },
] as const;

const DAMAGE_KEYS = ['em', 'thermal', 'kinetic', 'explosive'] as const;

const conditions = useConditions();
const { damagePreset, damage, setDamagePreset, setDamageShare } = conditions;

const damageOptions = computed(() =>
  ['uniform', 'em', 'thermal', 'kinetic', 'explosive', 'custom'].map((key) => ({
    value: key,
    label: i18n.t(`fitting.conditions.${key}`),
  })),
);

const repairLayer = ref<'shield' | 'armor' | 'hull' | 'passiveShield'>('shield');
const repairEhp = ref(false);
const showCustomDamage = ref(false);

const repairLabel = computed(
  () => repairOptions.value.find((option) => option.value === repairLayer.value)?.label ?? '',
);

const onRepairLayer = (value: string) => {
  repairLayer.value = value as typeof repairLayer.value;
};

const onDamagePreset = (value: string) => {
  setDamagePreset(value as Parameters<typeof setDamagePreset>[0]);
  showCustomDamage.value = value === 'custom';
};

const repairOptions = computed(() => [
  { value: 'shield', label: i18n.t('fitting.window.repairShield') },
  { value: 'armor', label: i18n.t('fitting.window.repairArmor') },
  { value: 'hull', label: i18n.t('fitting.window.repairStructure') },
  { value: 'passiveShield', label: i18n.t('fitting.window.repairPassiveShield') },
]);

const resists = (layer: 'shield' | 'armor' | 'hull') =>
  DAMAGE_TYPES.map((damage) => {
    const value = resistance(props.stats.resonance[layer][damage.key]);
    return {
      key: damage.key,
      title: damage.label,
      width: `${Math.round(value * 100)}%`,
      text: `${Math.round(value * 100)} %`,
    };
  });

const layers = computed(() => [
  {
    key: 'shield',
    label: i18n.t('fitting.stats.shield'),
    hp: `${wholeNumber(props.stats.shieldHp)} hp`,
    extra: '',
    resists: resists('shield'),
  },
  {
    key: 'armor',
    label: i18n.t('fitting.stats.armor'),
    hp: `${wholeNumber(props.stats.armorHp)} hp`,
    extra: '',
    resists: resists('armor'),
  },
  {
    key: 'hull',
    label: i18n.t('fitting.stats.hull'),
    hp: `${wholeNumber(props.stats.hullHp)} hp`,
    extra: '',
    resists: resists('hull'),
  },
]);

const repairText = computed(() => {
  const data = props.stats.repairs[repairLayer.value];
  const value = repairEhp.value ? data.ehp : data.hp;
  if (value <= 0) {
    return i18n.t('fitting.panel.noRepair');
  }
  return `${fixedNumber(value, 1)} ${repairEhp.value ? 'ehp/s' : 'hp/s'}`;
});

interface Row {
  key: string;
  label: string;
  value: string;
  wide?: boolean;
  danger?: boolean;
  tone?: string;
}

interface Group {
  key: string;
  title: string;
  summary: string;
  danger?: boolean;
  success?: boolean;
  rows: Row[];
}

const groups = computed<Group[]>(() => {
  const stats = props.stats;
  const cap = stats.capacitor;
  const capState = capacitorStatus(cap);
  const rechargeSeconds = cap.rechargeRate / 1000;
  const totalDps = stats.weaponDps + stats.droneDps + stats.fighterDps;
  const percent = capDeltaPercent(cap.delta, cap.capacity, rechargeSeconds);

  return [
    {
      key: 'capacitor',
      title: i18n.t('fitting.panel.capacitor'),
      summary: capState.stable
        ? i18n.t('fitting.rows.capStable', { percent: fixedNumber(capState.percent, 1) })
        : `${i18n.t('fitting.panel.depletes')} ${clock(capState.seconds)}`,
      danger: !capState.stable,
      success: capState.stable,
      rows: [
        {
          key: 'capacity',
          label: i18n.t('fitting.panel.capacity'),
          value: `${fixedNumber(cap.capacity, 1)} GJ / ${minutesSeconds(rechargeSeconds)}`,
          wide: true,
        },
        {
          key: 'delta',
          label: i18n.t('fitting.panel.delta'),
          value: `Δ ${fixedNumber(cap.delta, 1)} GJ/s (${signedPercent(percent).replace('+', '')})`,
          wide: true,
          danger: cap.delta < 0,
        },
      ],
    },
    {
      key: 'attack',
      title: i18n.t('fitting.panel.attack'),
      summary: `${fixedNumber(totalDps, 1)} dps`,
      rows: [
        {
          key: 'weaponDps',
          label: i18n.t('fitting.rows.weaponDps'),
          value: `${fixedNumber(stats.weaponDps, 1)} dps`,
        },
        {
          key: 'droneDps',
          label: i18n.t('fitting.rows.droneDps'),
          value: `${fixedNumber(stats.droneDps, 1)} dps`,
        },
        {
          key: 'fighterDps',
          label: i18n.t('fitting.rows.fighterDps'),
          value: `${fixedNumber(stats.fighterDps, 1)} dps`,
        },
        {
          key: 'volley',
          label: i18n.t('fitting.panel.volley'),
          value: `${wholeNumber(stats.weaponVolley)} hp`,
        },
      ],
    },
    {
      key: 'defense',
      title: i18n.t('fitting.panel.defense'),
      summary: `${wholeNumber(stats.ehp.total)} ehp`,
      rows: [],
    },
    {
      key: 'locking',
      title: i18n.t('fitting.panel.locking'),
      summary: distanceKm(stats.maxTargetRange),
      rows: [
        {
          key: 'sensor',
          label: `${i18n.t('fitting.rows.sensor')} · ${stats.sensorType}`,
          value: `${fixedNumber(stats.scanStrength, 2)} points`,
          tone: `sensor-${stats.sensorType}`,
        },
        {
          key: 'scanRes',
          label: i18n.t('fitting.rows.scanRes'),
          value: `${wholeNumber(stats.scanResolution)} mm`,
        },
        {
          key: 'signature',
          label: i18n.t('fitting.rows.signature'),
          value: `${wholeNumber(stats.signatureRadius)} m`,
        },
        {
          key: 'maxTargets',
          label: i18n.t('fitting.rows.maxTargets'),
          value: `${wholeNumber(stats.maxTargets)}x`,
        },
      ],
    },
    {
      key: 'navigation',
      title: i18n.t('fitting.panel.navigation'),
      summary: speedMs(stats.maxSpeed),
      rows: [
        {
          key: 'mass',
          label: i18n.t('fitting.panel.mass'),
          value: `${fixedNumber(stats.mass / 1000, 2)} t`,
        },
        {
          key: 'inertia',
          label: i18n.t('fitting.panel.inertia'),
          value: multiplier(stats.inertia),
        },
        {
          key: 'warp',
          label: i18n.t('fitting.panel.warp'),
          value: `${fixedNumber(stats.navigation.warpSpeed, 2)} AU/s`,
        },
        {
          key: 'align',
          label: i18n.t('fitting.rows.align'),
          value: seconds2(stats.alignTime),
        },
      ],
    },
    {
      key: 'drones',
      title: i18n.t('fitting.drones'),
      summary: `${fixedNumber(stats.droneDps, 1)} dps`,
      rows: [
        {
          key: 'bandwidth',
          label: i18n.t('fitting.panel.bandwidth'),
          value: `${wholeNumber(stats.drones.bandwidthUsed)}/${wholeNumber(stats.drones.bandwidth)} Mbit/sec`,
          danger: stats.drones.bandwidthUsed > stats.drones.bandwidth,
        },
        {
          key: 'bay',
          label: i18n.t('fitting.panel.bay'),
          value: `${fixedNumber(stats.drones.bayCapacity, 1)} m³`,
        },
        {
          key: 'active',
          label: i18n.t('fitting.panel.active'),
          value: `${wholeNumber(stats.drones.active)} ${i18n.t('fitting.panel.activeSuffix')}`,
        },
      ],
    },
  ];
});
</script>

<style scoped>
.stats-panel {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.stats-group {
  background: var(--panel-sub);
}

.stats-group-head {
  display: flex;
  align-items: center;
  gap: var(--s3);
  width: 100%;
  padding: 7px var(--s4);
  border: 0;
  background: var(--panel-2);
  color: var(--text);
  font: inherit;
  cursor: pointer;
  text-align: left;
}

.stats-group-head:hover {
  background: var(--button-bg-hover);
}

.stats-caret {
  color: var(--muted);
  font-size: 10px;
  transition: transform 0.12s var(--ease);
}

.stats-caret.is-open {
  transform: rotate(90deg);
}

.stats-group-title {
  font-size: var(--t-md);
}

.stats-group-summary {
  margin-left: auto;
  font-size: var(--t-md);
}

.is-danger {
  color: #ff4a3d;
}

.is-success {
  color: var(--ok);
}

.sensor-radar {
  color: #e06a6a;
}

.sensor-ladar {
  color: #d7a34a;
}

.sensor-magnetometric {
  color: #5a8de0;
}

.sensor-gravimetric {
  color: var(--ok);
}

.stats-group-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--s3) var(--s4) var(--s4);
}

.stats-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px var(--s6);
}

.stats-cell {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  min-width: 0;
  padding: 3px 0;
}

.stats-cell.is-wide {
  grid-column: 1 / -1;
}

.stats-label {
  color: var(--dim);
  font-size: var(--t-xs);
  white-space: nowrap;
}

.stats-value {
  margin-left: auto;
  color: var(--text);
  font-size: var(--t-md);
  white-space: nowrap;
}

.stats-extra {
  color: var(--muted);
  font-size: var(--t-sm);
}

.stats-defense-head,
.stats-layer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 156px;
  align-items: center;
  gap: var(--s4);
}

.stats-resist-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2px;
}

.stats-repair-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
}

.stats-repair-label {
  border: 0;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: var(--t-xs);
  cursor: pointer;
  text-align: left;
}

.stats-repair-label:hover {
  color: var(--accent);
}

.stats-repair-value {
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  cursor: pointer;
  text-align: left;
}

.stats-repair-value:hover {
  color: var(--accent);
}

.stats-head-preset {
  width: 96px;
  margin-left: auto;
}

.stats-damage-profile {
  display: flex;
  gap: 2px;
  margin: 2px 0 6px;
  border: 1px solid var(--line-soft);
  cursor: pointer;
}

.stats-damage-segment {
  min-width: 0;
  padding: 2px 4px;
  overflow: hidden;
  color: #0b1116;
  font-size: var(--t-xs);
  font-weight: 600;
  text-align: center;
  white-space: nowrap;
}

.stats-damage-segment.is-em {
  background: #d46a78;
}

.stats-damage-segment.is-thermal {
  background: #d89a62;
}

.stats-damage-segment.is-kinetic {
  background: #b9b96b;
}

.stats-damage-segment.is-explosive {
  background: #7c9bc9;
}

.stats-damage-custom {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 260px;
}

.stats-damage-slider {
  display: flex;
  flex-direction: column;
  gap: 1px;
  color: var(--muted);
  font-size: var(--t-xs);
}

.stats-resist-legend span {
  padding: 2px 0;
  border-bottom: 2px solid currentColor;
  font-size: var(--t-xs);
  text-align: center;
}

.stats-resist {
  --c: #888;
  --fill: 0%;
  padding: 2px 0;
  background: linear-gradient(to right, var(--c) var(--fill), #1c2329 var(--fill));
  color: #fff;
  font-size: var(--t-sm);
  text-align: center;
  text-shadow: 0 0 2px #000;
}

.is-em {
  --c: #1f76b8;
  color: #4aa3e8;
}

.is-thermal {
  --c: #b53a34;
  color: #e5564e;
}

.is-kinetic {
  --c: #6e757b;
  color: #aab2b8;
}

.is-explosive {
  --c: #b7791f;
  color: #e8a33a;
}

.stats-resist.is-em,
.stats-resist.is-thermal,
.stats-resist.is-kinetic,
.stats-resist.is-explosive {
  color: #fff;
}

.stats-manage {
  align-self: flex-end;
  margin-top: var(--s3);
  padding: 4px 12px;
  border: 1px solid var(--line-strong);
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}

.stats-manage:hover {
  border-color: var(--accent);
}
</style>
