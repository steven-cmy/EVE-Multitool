<template>
  <div class="graph">
    <div class="graph-bar">
      <n-select
        :value="view.axis"
        :options="axisOptions"
        size="small"
        class="graph-axis"
        :aria-label="t('fitting.graph.xAxis')"
        @update:value="setAxis"
      />
      <n-select
        :value="view.metric"
        :options="metricOptions"
        size="small"
        class="graph-axis"
        :aria-label="t('fitting.graph.yAxis')"
        @update:value="(metric: PlotMetric) => patch({ metric })"
      />
      <label class="graph-field">
        <span>{{ t('fitting.graph.range') }}</span>
        <n-input-number
          :value="view.range === undefined ? null : view.range / axisScale"
          :min="1 / axisScale"
          :max="AXIS_LIMIT[view.axis] / axisScale"
          :show-button="false"
          size="small"
          clearable
          :placeholder="t('fitting.graph.auto')"
          @update:value="setRange"
        >
          <template #suffix>{{ axisUnit }}</template>
        </n-input-number>
      </label>
      <label v-if="view.axis !== 'distance'" class="graph-field">
        <span>{{
          t(approaching ? 'fitting.graph.approach.start' : 'fitting.graph.distance')
        }}</span>
        <n-input-number
          :value="view.distance === undefined ? null : view.distance / 1000"
          :min="0"
          :max="1000"
          :show-button="false"
          size="small"
          clearable
          :placeholder="
            approaching && attacker
              ? String(approachStart(attacker) / 1000)
              : t('fitting.graph.anyDistance')
          "
          @update:value="setDistance"
        >
          <template #suffix>km</template>
        </n-input-number>
      </label>
      <label
        v-if="view.axis === 'time'"
        class="graph-field"
        v-tip="t('fitting.graph.approach.tip')"
      >
        <n-switch
          :value="approaching"
          size="small"
          class="graph-approach"
          @update:value="setApproach"
        />
        <span>{{ t('fitting.graph.approach.label') }}</span>
      </label>
    </div>

    <div v-if="error" class="graph-note is-error">{{ error }}</div>
    <div v-else-if="!attacker" class="graph-note">{{ t('fitting.loading') }}</div>
    <div v-else-if="attacker.weapons.length === 0" class="graph-note">
      {{ t('fitting.graph.noWeapons') }}
    </div>
    <DamageChart
      v-else
      :lines="lines"
      :scale-key="`${view.axis}:${view.metric}:${approaching}`"
      :range="range"
      :stepped="view.axis === 'time'"
      :x-title="`${t(`fitting.graph.axis.${view.axis}`)} (${axisUnit})`"
      :x-unit="axisUnit"
      :format-x="formatX"
      :format-y="formatY"
      :peak-label="t('fitting.graph.peak')"
      :label="t('fitting.graph.title')"
    />

    <p v-if="approaching" class="graph-approach-note">
      {{ t('fitting.graph.approach.short') }}
      <HelpHint :label="$t('help.calc')">{{ t('fitting.graph.approach.note') }}</HelpHint>
    </p>

    <div class="graph-motion">
      <fieldset v-for="side in SIDES" :key="side.key">
        <legend>{{ t(`fitting.graph.${side.key}`) }}</legend>
        <VectorDial
          :angle="view[side.angle]"
          :speed="Math.round(view[side.speed] * 100)"
          :direction-only="angleOnly(side.key)"
          :label="`${t(`fitting.graph.${side.key}`)} · ${t('fitting.graph.angle')} / ${t('fitting.graph.speed')}`"
          :value-text="dialText(side)"
          :hint="t(angleOnly(side.key) ? 'fitting.graph.dialAngleHint' : 'fitting.graph.dialHint')"
          @preview="(value) => previewMotion(side, value)"
          @commit="(value) => commitMotion(side, value)"
          @nudge="(value) => nudgeMotion(side, value)"
        />
        <div class="graph-fields">
          <label class="graph-field">
            <span>{{ t('fitting.graph.speed') }}</span>
            <n-input-number
              :value="Math.round(view[side.speed] * 100)"
              :min="0"
              :max="100"
              :step="10"
              size="small"
              :disabled="angleOnly(side.key)"
              @update:value="(value: number | null) => setSpeed(side.speed, value)"
            >
              <template #suffix>%</template>
            </n-input-number>
          </label>
          <label class="graph-field">
            <span v-tip="t('fitting.graph.angleHint')">{{ t('fitting.graph.angle') }}</span>
            <n-input-number
              :value="view[side.angle]"
              :min="-180"
              :max="180"
              :step="15"
              size="small"
              @update:value="(value: number | null) => setAngle(side.angle, value)"
            >
              <template #suffix>°</template>
            </n-input-number>
          </label>
        </div>
      </fieldset>
      <fieldset>
        <legend>{{ t('fitting.graph.include') }}</legend>
        <n-checkbox
          v-for="key in OPTION_KEYS"
          :key="key"
          size="small"
          :checked="view.options[key]"
          @update:checked="(on: boolean) => patchOptions({ [key]: on })"
        >
          {{ t(`fitting.graph.options.${key}`) }}
        </n-checkbox>
        <label class="graph-field">
          <span>{{ t('fitting.graph.drones.label') }}</span>
          <n-select
            :value="view.options.drones"
            :options="droneOptions"
            size="small"
            class="graph-drones"
            @update:value="(drones: DroneMode) => patchOptions({ drones })"
          />
        </label>
      </fieldset>
    </div>

    <p v-if="inertHint" class="graph-inert">
      {{ t(`fitting.graph.inert.${inertHint}`) }}
      <button v-if="inertHint === 'ideal'" type="button" class="graph-own" @click="useOwnFit">
        {{ t('fitting.graph.inert.useOwn') }}
      </button>
    </p>

    <section class="graph-targets">
      <div v-for="(target, index) in view.targets" :key="index" class="graph-target">
        <span class="graph-swatch" :style="{ background: COLORS[index] }" />
        <b class="graph-target-name" v-tip="names[index]">{{ names[index] }}</b>
        <template v-if="target.kind === 'profile'">
          <label v-for="(damage, type) in DAMAGE_KEYS" :key="damage" class="graph-small">
            <span>{{ t(`fitting.conditions.${damage}`) }}</span>
            <n-input-number
              :value="Number((target.resists[type]! * 100).toFixed(2))"
              :min="0"
              :max="100"
              :show-button="false"
              size="tiny"
              @update:value="(value: number | null) => setResist(index, target, type, value)"
            >
              <template #suffix>%</template>
            </n-input-number>
          </label>
          <label v-for="field in PROFILE_FIELDS" :key="field.key" class="graph-small">
            <span>{{ t(`fitting.graph.${field.key}`) }}</span>
            <n-input-number
              :value="target[field.key]"
              :min="field.min"
              :max="field.max"
              :show-button="false"
              size="tiny"
              :placeholder="field.key === 'signature' ? '∞' : ''"
              @update:value="
                (value: number | null) =>
                  editProfile(index, target, {
                    [field.key]: field.key === 'signature' ? value : (value ?? 0),
                  })
              "
            >
              <template #suffix>{{ field.unit }}</template>
            </n-input-number>
          </label>
        </template>
        <template v-else>
          <TypeLabel
            :type-id="target.fit.ship.type_id"
            :name="typeName(target.fit.ship.type_id)"
            :icon="false"
            class="graph-hull"
          />
          <n-select
            :value="target.skills"
            :options="skillOptions"
            size="tiny"
            class="graph-choice"
            :aria-label="t('fitting.skills.label')"
            @update:value="(skills: 'all5' | 'current') => setTarget(index, { ...target, skills })"
          />
          <n-select
            :value="target.resistMode"
            :options="resistOptions"
            size="tiny"
            class="graph-choice"
            :aria-label="t('fitting.graph.resistMode.label')"
            @update:value="(resistMode: ResistMode) => setTarget(index, { ...target, resistMode })"
          />
          <span v-if="targetProfiles[index]" class="graph-hull num">
            {{ Math.round(targetProfiles[index]!.speed.value) }} m/s ·
            {{ Math.round(targetProfiles[index]!.signature.value) }} m
          </span>
        </template>
        <button
          type="button"
          class="graph-remove"
          :aria-label="t('fitting.graph.remove')"
          v-tip="t('fitting.graph.remove')"
          @click="patch({ targets: view.targets.filter((_, at) => at !== index) })"
        >
          ×
        </button>
      </div>
      <n-select
        v-if="view.targets.length < MAX_TARGETS"
        :value="null"
        :options="targetOptions"
        size="small"
        filterable
        :filter="filterByName"
        class="graph-add"
        :placeholder="t('fitting.graph.addTarget')"
        @update:value="addTarget"
      />
      <p class="graph-hint">
        {{ $t('help.calc') }}
        <HelpHint :label="$t('help.calc')">{{ t('fitting.graph.hint') }}</HelpHint>
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { vTip } from '@/shared/ui/tip';
import { filterByName } from '@/shared/names/filterByName';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Fit } from '@eveshipfit/dogma-engine';
import DamageChart, { type DamageLine } from '@/modules/fitting/ui/DamageChart.vue';
import VectorDial from '@/modules/fitting/ui/VectorDial.vue';
import type { FitSource } from '@/modules/fitting/ui/useFitScenario';
import {
  approachStart,
  autoRange,
  damageCurve,
  fitTarget,
  profileTarget,
  type DroneMode,
  type GraphOptions,
  type GraphTarget,
  type ResistMode,
} from '@/modules/fitting/domain/damageGraph';
import type {
  CombatProfile,
  DamageVector,
  WeaponKind,
} from '@/modules/fitting/domain/engine/combat';
import {
  AXIS_LIMIT,
  DRONE_MODES,
  MAX_TARGETS,
  metricsFor,
  PLOT_AXES,
  profileOf,
  RESIST_MODES,
  type FitTarget,
  type GraphSettings,
  type PlotAxis,
  type PlotMetric,
  type ProfileTarget,
  type TargetSpec,
} from '@/modules/fitting/domain/graphSettings';
import {
  TARGET_PRESET_GROUPS,
  TARGET_PRESETS,
  type TargetPreset,
} from '@/modules/fitting/domain/targetProfiles';
import type { DialValue } from '@/modules/fitting/domain/vectorDial';
import { withoutScenario } from '@/modules/fitting/domain/scenario';
import TypeLabel from '@/shared/type/TypeLabel.vue';

const props = defineProps<{
  /** 已保存的设置；界面和画图用下面的 view，拖动圆盘时先变 */
  settings: GraphSettings;
  attacker?: CombatProfile;
  /** 和 settings.targets 一一对应，只有装配目标才有 */
  targetProfiles: (CombatProfile | undefined)[];
  sources: FitSource[];
  /** 正在编辑的这套装配，也能当目标 */
  ownFit: FitSource;
  typeName: (typeID: number) => string;
  error?: string;
}>();
const emit = defineEmits<{ update: [settings: GraphSettings] }>();
const { t, locale } = useI18n();

/** 曲线颜色按目标的位置固定；在面板底色上验证过色觉障碍下也分得开 */
const COLORS = ['#3d9fc0', '#c98a2b', '#9a78d6', '#4f9e73'] as const;
const OPTION_KEYS = ['resists', 'projected', 'lockRange', 'droneRange'] as const;
const DAMAGE_KEYS = ['em', 'thermal', 'kinetic', 'explosive'] as const;
const PROFILE_FIELDS = [
  { key: 'speed', min: 0, max: 50_000, unit: 'm/s' },
  { key: 'signature', min: 1, max: 100_000, unit: 'm' },
  { key: 'radius', min: 0, max: 100_000, unit: 'm' },
] as const;
const SIDES = [
  { key: 'attacker', speed: 'attackerSpeed', angle: 'attackerAngle' },
  { key: 'target', speed: 'targetSpeed', angle: 'targetAngle' },
] as const;
const DAMAGE_CONTROL = 2048;

/* ---------- 圆盘 ---------- */
type Motion = Pick<
  GraphSettings,
  'attackerSpeed' | 'attackerAngle' | 'targetSpeed' | 'targetAngle'
>;
type Side = (typeof SIDES)[number];
/** 拖动中还没保存的速度和角度：曲线马上跟着变，松手才存一次，免得塞满撤销记录 */
const draft = ref<Partial<Motion>>();
const view = computed<GraphSettings>(() => ({ ...props.settings, ...draft.value }));

const patch = (change: Partial<GraphSettings>) => {
  const next = { ...view.value, ...change };
  clearTimeout(nudgeTimer);
  draft.value = undefined;
  emit('update', next);
};
const previewMotion = (side: Side, value: DialValue) => {
  clearTimeout(nudgeTimer);
  draft.value = { ...draft.value, [side.angle]: value.angle, [side.speed]: value.speed / 100 };
};
const commitMotion = (side: Side, value: DialValue) => {
  previewMotion(side, value);
  patch({});
};
let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
const nudgeMotion = (side: Side, value: DialValue) => {
  previewMotion(side, value);
  nudgeTimer = setTimeout(() => patch({}), 400);
};
onBeforeUnmount(() => {
  if (draft.value) {
    patch({});
  }
});
/** 横轴就是目标速度时，目标只能调角度 */
const angleOnly = (side: Side['key']): boolean =>
  side === 'target' && view.value.axis === 'targetSpeed';
const dialText = (side: Side): string =>
  [
    `${view.value[side.angle]}°`,
    ...(angleOnly(side.key) ? [] : [`${Math.round(view.value[side.speed] * 100)}%`]),
  ].join(', ');

const patchOptions = (change: Partial<GraphOptions>) =>
  patch({ options: { ...view.value.options, ...change } });
const setSpeed = (key: 'attackerSpeed' | 'targetSpeed', percent: number | null) => {
  if (percent !== null) {
    patch({ [key]: percent / 100 });
  }
};
const setAngle = (key: 'attackerAngle' | 'targetAngle', angle: number | null) => {
  if (angle !== null) {
    patch({ [key]: angle });
  }
};
const setDistance = (km: number | null) => patch({ distance: km === null ? undefined : km * 1000 });

/* ---------- 坐标轴 ---------- */
const UNITS: Record<PlotAxis, string> = {
  distance: 'km',
  time: 's',
  targetSpeed: 'm/s',
  targetSignature: 'm',
};
const axisUnit = computed(() => UNITS[view.value.axis]);
/** 界面上的一个单位等于内部的多少（距离内部用米） */
const axisScale = computed(() => (view.value.axis === 'distance' ? 1000 : 1));
const axisOptions = computed(() =>
  PLOT_AXES.map((value) => ({ value, label: t(`fitting.graph.axis.${value}`) })),
);
const metricOptions = computed(() =>
  metricsFor(view.value.axis).map((value) => ({
    value,
    label: t(`fitting.graph.metric.${value}`),
  })),
);
const setAxis = (axis: PlotAxis) =>
  patch({
    axis,
    range: undefined,
    metric: metricsFor(axis).includes(view.value.metric) ? view.value.metric : 'dps',
  });
/** 接近过程只有时间轴才有意义：别的横轴不显示开关，存着的开关也不起作用 */
const approaching = computed(
  () => view.value.axis === 'time' && view.value.options.approach === true,
);
const setApproach = (on: boolean) => patchOptions({ approach: on || undefined });
const setRange = (value: number | null) =>
  patch({ range: value === null ? undefined : value * axisScale.value });

const formatX = (value: number): string => {
  const shown = value / axisScale.value;
  return shown.toLocaleString(locale.value, { maximumFractionDigits: shown < 20 ? 1 : 0 });
};
const formatY = (value: number): string =>
  value >= 100_000
    ? value.toLocaleString(locale.value, { notation: 'compact', maximumFractionDigits: 1 })
    : value.toLocaleString(locale.value, { maximumFractionDigits: value < 20 ? 1 : 0 });

/* ---------- 曲线 ---------- */
const targets = computed<(GraphTarget | undefined)[]>(() =>
  view.value.targets.map((target, index) => {
    if (target.kind === 'profile') {
      return profileTarget(target);
    }
    const profile = props.targetProfiles[index];
    return profile && fitTarget(profile, target.resistMode);
  }),
);
const range = computed(() => {
  const { attacker } = props;
  if (view.value.range !== undefined) {
    return view.value.range;
  }
  const known = targets.value.filter((target): target is GraphTarget => target !== undefined);
  return attacker ? autoRange(view.value.axis, attacker, known) : 1;
});
const lines = computed<DamageLine[]>(() => {
  const { attacker } = props;
  const { axis, metric, options } = view.value;
  if (!attacker) {
    return [];
  }
  return targets.value.flatMap((target, index) =>
    target
      ? [
          {
            key: String(index),
            name: names.value[index]!,
            color: COLORS[index]!,
            points: damageCurve(axis, metric, range.value, attacker, target, view.value, options),
          },
        ]
      : [],
  );
});

/* ---------- 目标 ---------- */
const presetName = ({ label }: TargetPreset): string => {
  switch (label.kind) {
    case 'ideal':
      return t('fitting.graph.ideal');
    case 'uniform':
      return t('fitting.graph.uniform', { percent: label.percent });
    case 'npc':
      return t(`fitting.conditions.npc.${label.faction}`);
    case 'type':
      return props.typeName(label.typeID);
    case 'ship': {
      const layer = t(`fitting.graph.layers.${label.layer}`);
      if (label.race) {
        return `${t(`fitting.conditions.npc.${label.race}`)} · ${layer}`;
      }
      return label.damageControl ? `${layer} + ${props.typeName(DAMAGE_CONTROL)}` : layer;
    }
  }
};
const names = computed(() =>
  view.value.targets.map((target) => {
    if (target.kind === 'fit') {
      return target.name || props.typeName(target.fit.ship.type_id);
    }
    const preset = target.preset ? TARGET_PRESETS.get(target.preset) : undefined;
    if (!preset) {
      return t('fitting.graph.custom');
    }
    const group = TARGET_PRESET_GROUPS.find((entry) => entry.presets.includes(preset))!;
    return group.key === 'basic'
      ? presetName(preset)
      : `${t(`fitting.graph.groups.${group.key}`)} · ${presetName(preset)}`;
  }),
);
const targetOptions = computed(() => [
  {
    type: 'group' as const,
    key: 'fits',
    label: t('fitting.graph.groups.fits'),
    children: props.sources.map((source) => ({
      value: `fit:${source.key}`,
      label: `${source.name} · ${props.typeName(source.shipTypeID)}`,
    })),
  },
  ...TARGET_PRESET_GROUPS.map((group) => ({
    type: 'group' as const,
    key: group.key,
    label: t(`fitting.graph.groups.${group.key}`),
    children: group.presets.map((preset) => ({
      value: `preset:${preset.key}`,
      label: presetName(preset),
    })),
  })),
]);
const skillOptions = computed(() => [
  { value: 'all5', label: t('fitting.skills.all5') },
  { value: 'current', label: t('fitting.boosts.currentSkills') },
]);
const resistOptions = computed(() =>
  RESIST_MODES.map((value) => ({ value, label: t(`fitting.graph.resistMode.${value}`) })),
);
const droneOptions = computed(() =>
  DRONE_MODES.map((value) => ({ value, label: t(`fitting.graph.drones.${value}`) })),
);

const setTarget = (index: number, target: TargetSpec) =>
  patch({ targets: view.value.targets.map((entry, at) => (at === index ? target : entry)) });

/** 改过数值就不再是那个预设 */
const editProfile = (index: number, target: ProfileTarget, change: Partial<ProfileTarget>) =>
  setTarget(index, { ...target, ...change, preset: undefined });
const setResist = (index: number, target: ProfileTarget, type: number, percent: number | null) =>
  editProfile(index, target, {
    resists: target.resists.map((value, at) =>
      at === type ? (percent ?? 0) / 100 : value,
    ) as DamageVector,
  });

const fitTargetOf = (source: FitSource): FitTarget => ({
  kind: 'fit',
  name: source.name,
  fit: JSON.parse(JSON.stringify(withoutScenario(source.fit))) as Fit,
  skills: 'all5',
  resistMode: 'auto',
});

const addTarget = (value: string) => {
  const preset = value.startsWith('preset:') ? TARGET_PRESETS.get(value.slice(7)) : undefined;
  const source = props.sources.find((entry) => `fit:${entry.key}` === value);
  const added: TargetSpec | undefined = preset ? profileOf(preset) : source && fitTargetOf(source);
  if (added) {
    patch({ targets: [...view.value.targets, added] });
  }
};

/* ---------- 改了数值曲线也不会动的情况 ---------- */
/** 伤害只看目标速度和信号半径，和角度、本舰速度无关的武器 */
const ANGLE_FREE = new Set<WeaponKind>(['missile', 'smartbomb', 'bomb', 'guidedBomb', 'vorton']);
const inertHint = computed<'ideal' | 'missile' | undefined>(() => {
  const weapons = props.attacker?.weapons ?? [];
  const { axis, targets: specs } = view.value;
  // 接近过程里速度和角度决定什么时候命中，总有影响
  if (weapons.length === 0 || specs.length === 0 || approaching.value) {
    return undefined;
  }
  if (
    axis !== 'targetSignature' &&
    specs.every((target) => target.kind === 'profile' && target.signature === null) &&
    // 无人机、舰载机追不追得上还要看速度
    !weapons.some((weapon) => weapon.kind === 'drone' || weapon.kind === 'fighter')
  ) {
    return 'ideal';
  }
  return weapons.every((weapon) => ANGLE_FREE.has(weapon.kind)) ? 'missile' : undefined;
});
/** 换掉没有信号半径的目标，用这套装配自己 */
const useOwnFit = () => patch({ targets: [fitTargetOf(props.ownFit)] });
</script>

<style scoped>
.graph {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.graph-bar,
.graph-motion,
.graph-target {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3) var(--s4);
}

.graph-axis {
  width: 160px;
}

.graph-field,
.graph-small {
  display: inline-flex;
  align-items: center;
  gap: var(--s3);
  color: var(--muted);
  font-size: var(--t-sm);
  white-space: nowrap;
}

.graph-field :deep(.n-input-number) {
  width: 124px;
}

.graph-small :deep(.n-input-number) {
  width: 80px;
}

.graph-note {
  display: grid;
  min-height: 200px;
  color: var(--muted);
  font-size: var(--t-sm);
  place-items: center;
}

.graph-note.is-error {
  color: var(--danger);
}

.graph-motion {
  align-items: stretch;
}

.graph-motion fieldset {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3) var(--s4);
  min-width: 0;
  margin: 0;
  padding: var(--s3) var(--s4);
  border: 1px solid var(--line-soft);
}

.graph-motion legend {
  padding: 0 var(--s2);
  color: var(--text-soft);
  font-size: var(--t-sm);
}

.graph-drones {
  width: 180px;
}

.graph-targets {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.graph-target {
  padding: var(--s3);
  background: var(--panel-sub);
}

.graph-swatch {
  flex: none;
  width: 14px;
  height: 4px;
}

.graph-target-name {
  max-width: 240px;
  overflow: hidden;
  color: var(--text);
  font-size: var(--t-sm);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-hull {
  color: var(--muted);
  font-size: var(--t-sm);
}

.graph-choice {
  width: 140px;
}

.graph-remove {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--t-md);
  cursor: pointer;
}

.graph-remove:hover {
  color: var(--text);
}

.graph-add {
  max-width: 420px;
}

.graph-approach-note {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--muted);
}
.graph-inert {
  margin: 0;
  color: var(--warn);
  font-size: var(--t-sm);
}

.graph-own {
  margin-left: var(--s2);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.graph-hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-xs);
}
.graph-fields {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
</style>
