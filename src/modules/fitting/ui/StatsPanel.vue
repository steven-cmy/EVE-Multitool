<template>
  <div class="stats-panel">
    <section v-for="group in groups" :key="group.key" class="stats-group">
      <div class="stats-group-head" @click="toggle(group.key)">
        <button type="button" class="stats-group-open" :aria-expanded="open[group.key]">
          <span class="stats-caret" :class="{ 'is-open': open[group.key] }" aria-hidden="true"
            >▸</span
          >
          <span class="stats-group-title">{{ group.title }}</span>
        </button>
        <button
          v-if="group.key === 'defense'"
          v-tip="i18n.t('fitting.panel.toggleEhp')"
          type="button"
          class="stats-group-summary stats-unit num"
          :class="toneClass(group)"
          @click.stop="defenseUnit.toggle()"
        >
          {{ group.summary }}
        </button>
        <span v-else class="stats-group-summary num" :class="toneClass(group)">
          {{ group.summary }}
        </span>
      </div>

      <div v-show="open[group.key]" class="stats-group-body">
        <div v-if="group.key === 'defense'" class="stats-profile-row">
          <div class="stats-cell">
            <n-popover
              :show="showCustomDamage"
              trigger="manual"
              placement="bottom-start"
              @update:show="(value: boolean) => (showCustomDamage = value)"
            >
              <template #trigger>
                <div class="stats-profile-control">
                  <span class="stats-label">{{ i18n.t('fitting.conditions.damage') }}</span>
                  <n-dropdown
                    trigger="click"
                    scrollable
                    :options="damageOptions"
                    :menu-props="damageMenuProps"
                    size="small"
                    @select="onDamagePreset"
                    @update:show="(value: boolean) => value && loadAmmoNames()"
                  >
                    <button type="button" class="stats-profile-select" @click.stop>
                      <span>{{ damageLabel(damagePreset) }}</span>
                      <span aria-hidden="true">▾</span>
                    </button>
                  </n-dropdown>
                </div>
              </template>
              <div class="stats-damage-custom">
                <label v-for="type in DAMAGE_KEYS" :key="type" class="stats-damage-slider">
                  <span
                    >{{ i18n.t(`fitting.conditions.${type}`) }}
                    {{ Math.round((damage[type] ?? 0) * 100) }}%</span
                  >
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
          </div>
          <div class="stats-resist-row">
            <span
              v-for="type in DAMAGE_TYPES"
              :key="type.key"
              class="stats-resist num"
              :class="`is-${type.key}`"
              :style="{ '--fill': `${Math.round((damage[type.key] ?? 0) * 100)}%` }"
              v-tip="
                `${i18n.t(`fitting.conditions.${type.key}`)} ${Math.round((damage[type.key] ?? 0) * 100)}%`
              "
            >
              {{ Math.round((damage[type.key] ?? 0) * 100) }}%
            </span>
          </div>
        </div>

        <div v-if="group.key === 'structure'" class="stats-security">
          <span class="stats-label">{{ i18n.t('fitting.structure.security') }}</span>
          <n-dropdown trigger="click" size="small" :options="securityOptions" @select="onSecurity">
            <button
              type="button"
              class="stats-profile-select"
              v-tip="i18n.t('fitting.structure.securityHint')"
              @click.stop
            >
              <span>{{ securityLabel(conditions.structureSecurity.value) }}</span>
              <span aria-hidden="true">▾</span>
            </button>
          </n-dropdown>
        </div>

        <label
          v-if="group.key === 'defense' && showReactive"
          class="stats-reactive"
          v-tip="i18n.t('fitting.conditions.reactiveHint')"
        >
          <span>{{ i18n.t('fitting.conditions.reactive') }}</span>
          <n-switch v-model:value="conditions.reactiveAdapt.value" size="small" />
        </label>
        <div v-if="group.key === 'defense'" class="stats-defense-head">
          <div class="stats-cell">
            <div class="stats-repair-controls">
              <n-dropdown trigger="click" :options="repairOptions" @select="onRepairLayer">
                <button type="button" class="stats-repair-label">
                  {{ i18n.t('fitting.panel.repair') }} · {{ repairLabel }} ▾
                </button>
              </n-dropdown>
              <img class="stats-icon" :src="clientArtUrl(REPAIR_ICON[repairLayer])" alt="" />
              <button
                type="button"
                v-tip="i18n.t('fitting.panel.toggleEhp')"
                class="stats-repair-value stats-unit num"
                :class="toneClass({ tone: repairTone })"
                @click="defenseUnit.toggle()"
              >
                {{ repairText }}
              </button>
            </div>
          </div>
          <div class="stats-resist-row stats-resist-legend" aria-hidden="true">
            <span
              v-for="damageType in DAMAGE_TYPES"
              :key="damageType.key"
              :class="`is-${damageType.key}`"
              v-tip="i18n.t(`fitting.conditions.${damageType.key}`)"
            >
              <img class="stats-icon" :src="clientArtUrl(`${damageType.key}resistance`)" alt="" />
            </span>
          </div>
        </div>

        <template v-if="group.key === 'defense'">
          <div v-for="layer in layers" :key="layer.key" class="stats-layer">
            <div class="stats-cell">
              <button
                v-tip="`${layer.label} · ${i18n.t('fitting.panel.toggleEhp')}`"
                type="button"
                class="stats-unit stats-layer-hp"
                @click="defenseUnit.toggle()"
              >
                <img class="stats-icon" :src="clientArtUrl(layer.art)" alt="" />
                <span class="stats-label is-hidden">{{ layer.label }}</span>
                <span class="stats-value num" :class="toneClass(layer)">{{ layer.hp }}</span>
              </button>
            </div>
            <div class="stats-resist-row">
              <span
                v-for="res in layer.resists"
                :key="res.key"
                class="stats-resist num"
                :class="[`is-${res.key}`, toneClass(res)]"
                :style="{ '--fill': res.width }"
                v-tip="`${i18n.t(`fitting.conditions.${res.key}`)}: ${res.exact}`"
              >
                {{ res.text }}
              </span>
            </div>
          </div>
        </template>

        <div v-else-if="group.key === 'capacitor'" class="stats-capacitor">
          <CapacitorRing :level="capLevel" :capacity="shown.capacitor.capacity" />
          <div class="stats-capacitor-lines">
            <div v-for="row in group.rows" :key="row.key" class="stats-cell" v-tip="row.label">
              <span class="stats-label is-hidden">{{ row.label }}</span>
              <span class="stats-value num"
                ><span :class="toneClass(row)">{{ row.value }}</span
                >{{ row.tail }}</span
              >
            </div>
          </div>
        </div>

        <div v-else class="stats-grid">
          <div
            v-for="row in group.rows"
            :key="row.key"
            class="stats-cell"
            :class="{ 'is-wide': row.wide }"
            v-tip="row.hint ? `${row.label} · ${row.hint}` : row.label"
          >
            <img
              v-if="ROW_ICON[row.key]"
              class="stats-icon"
              :src="clientArtUrl(ROW_ICON[row.key]!)"
              alt=""
            />
            <span class="stats-label" :class="{ 'is-hidden': iconOnly(row) }">{{ row.label }}</span>
            <button
              v-if="row.key === 'mass'"
              type="button"
              class="stats-value stats-unit num"
              :class="toneClass(row)"
              @click="massUnit.toggle()"
            >
              {{ row.value }}
            </button>
            <span v-else class="stats-value num" :class="toneClass(row)">
              <SensorIcon v-if="row.sensor" :type="row.sensor" />
              {{ row.value }}
            </span>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script lang="ts">
import { reactive } from 'vue';

/** 分组的展开状态放在模块级：切到另一艘船时面板重新挂载也保持 */
const open = reactive<Record<string, boolean>>({
  structure: true,
  capacitor: true,
  attack: true,
  defense: true,
  locking: true,
  navigation: true,
  drones: true,
});
</script>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { computed, onMounted, ref } from 'vue';
import type { DropdownOption } from 'naive-ui';
import { getSearchRowMap, searchRowName } from '@/core/sde';
import { pickLocale } from '@/core/sde/locale';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import {
  AMMO_PROFILES,
  NPC_PROFILES,
  SINGLE_DAMAGE,
} from '@/modules/fitting/domain/damageProfiles';
import {
  SITE_PREFIX,
  type SiteProfile,
  type SiteWave,
} from '@/modules/fitting/domain/siteProfiles';
import { useI18n } from 'vue-i18n';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import type { StructureCore } from '@/modules/fitting/ui/useFitCore';
import {
  SECURITY_LEVELS,
  type Conditions,
  type SecurityLevel,
} from '@/modules/fitting/ui/useConditions';
import SensorIcon from '@/shared/type/SensorIcon.vue';
import CapacitorRing from '@/modules/fitting/ui/CapacitorRing.vue';
import { clientArtUrl } from '@/modules/fitting/ui/clientArt';
import { defenseUnit, massUnit } from '@/modules/fitting/ui/panelUnits';
import { resistance } from '@/modules/fitting/domain/format';
import { dominantRepairLayer, type RepairLayer } from '@/modules/fitting/domain/repair';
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
} from '@/modules/fitting/domain/gameFormat';

const props = defineProps<{
  stats: FitStats;
  /** 预览：装上悬停的装备后的属性；和 `stats` 比，变好的绿、变差的红 */
  preview?: FitStats;
  conditions: Conditions;
  /** 装了反应装甲时显示自适应开关 */
  showReactive?: boolean;
  /** 建筑的量子核心；不需要核心的没有 */
  core?: StructureCore;
}>();
const i18n = useI18n();
/** 面板上显示的属性：有预览时是装上后的结果 */
const shown = computed(() => props.preview ?? props.stats);

type Tone = 'better' | 'worse' | undefined;

/** 显示出来的文字没变就不变色；`score` 越大越好 */
const toneOf = (
  now: { text: string; score?: number },
  before?: { text: string; score?: number },
): Tone => {
  if (!props.preview || before?.score === undefined || now.score === undefined) {
    return undefined;
  }
  if (now.text === before.text || now.score === before.score) {
    return undefined;
  }
  return now.score > before.score ? 'better' : 'worse';
};

const toneClass = (entry: { tone?: Tone; danger?: boolean; success?: boolean }) => ({
  'is-danger': !entry.tone && entry.danger,
  'is-success': !entry.tone && entry.success,
  'is-better': entry.tone === 'better',
  'is-worse': entry.tone === 'worse',
});

const toggle = (key: string) => {
  open[key] = !open[key];
};

const DAMAGE_TYPES = [
  { key: 'em' },
  { key: 'thermal' },
  { key: 'kinetic' },
  { key: 'explosive' },
] as const;

/** 属性名前面的客户端图标；没有对应图标的行只有文字 */
const ROW_ICON: Record<string, string> = {
  weaponDps: 'turretdps',
  droneDps: 'dronedps',
  volley: 'alphastrike',
  scanRes: 'scanresolution',
  signature: 'signatureradius',
  maxTargets: 'maximumlockedtargets',
  mass: 'mass',
  inertia: 'inertiamodifier',
  warp: 'warpspeed',
  align: 'aligntime',
  bandwidth: 'bandwidth',
};

const REPAIR_ICON: Record<RepairLayer, string> = {
  shield: 'shieldboostrate',
  armor: 'armorrepairrate',
  hull: 'hullrepairrate',
  passiveShield: 'passiveshieldrecharge',
};

/** 游戏里这些行只有图标和数值，名称在悬停提示里 */
const iconOnly = (row: Row): boolean =>
  Boolean(ROW_ICON[row.key] || row.sensor) || row.key === 'active';

const capLevel = computed(() => {
  const state = capacitorStatus(shown.value.capacitor);
  return state.stable ? state.percent / 100 : 0;
});

const DAMAGE_KEYS = ['em', 'thermal', 'kinetic', 'explosive'] as const;

const conditions = props.conditions;
const { damagePreset, damage, dropSiteProfile, setDamagePreset, setDamageShare, siteProfiles } =
  conditions;

const lang = computed(() => useLanguageStore().getNameLang());
/** 弹药名称：打开菜单时从 SDE 读 */
const ammoNames = ref(new Map<number, string>());
const loadAmmoNames = async () => {
  // 名称从搜索索引里一次读出，不逐个请求
  const rows = await getSearchRowMap().catch(() => undefined);
  if (!rows) {
    return;
  }
  ammoNames.value = new Map(
    AMMO_PROFILES.flatMap(({ typeID }) => {
      const row = rows.get(typeID);
      const name = row && searchRowName(row, lang.value);
      return name ? [[typeID, name] as const] : [];
    }),
  );
};

const damageLabel = (key: string): string => {
  if (key.startsWith('npc:')) {
    return i18n.t(`fitting.conditions.npc.${key.slice(4)}`);
  }
  if (key.startsWith('ammo:')) {
    const typeID = Number(key.slice(5));
    return (
      ammoNames.value.get(typeID) ??
      AMMO_PROFILES.find((entry) => entry.typeID === typeID)?.name ??
      key
    );
  }
  const site = siteProfiles.value.find(({ id }) => SITE_PREFIX + id === key);
  if (site) {
    return siteLabel(site);
  }
  return i18n.t(`fitting.conditions.${key}`);
};

/** 例如：血袭者藏身处 第 1 间 第 2 波 */
const siteLabel = ({ site, room, waves }: SiteProfile): string => {
  const text = (key: string, named = {}) => i18n.t(`fitting.conditions.site.${key}`, named);
  const wave = (one: SiteWave) =>
    typeof one === 'string' ? text(one) : one ? text('wave', { number: one }) : text('arrival');
  return [
    pickLocale(site, lang.value),
    room && text('room', { number: room }),
    waves === 'all' ? text('all') : waves.map(wave).join(' + '),
  ]
    .filter(Boolean)
    .join(' ');
};
const REMOVE_PREFIX = 'remove-';

/** 均匀在最上，自定义在最下，单一伤害、NPC、弹药各自一个子菜单 */
const damageOptions = computed<DropdownOption[]>(() => {
  const option = (key: string): DropdownOption => ({ key, label: damageLabel(key) });
  const ammoKinds = [...new Set(AMMO_PROFILES.map((entry) => entry.kind))];
  return [
    option('uniform'),
    {
      key: 'single',
      label: i18n.t('fitting.conditions.single'),
      children: SINGLE_DAMAGE.map(option),
    },
    {
      key: 'npc',
      label: i18n.t('fitting.conditions.npcMenu'),
      children: Object.keys(NPC_PROFILES).map((key) => option(`npc:${key}`)),
    },
    {
      key: 'ammo',
      label: i18n.t('fitting.conditions.ammoMenu'),
      children: ammoKinds.map((kind) => ({
        key: `ammo-kind:${kind}`,
        label: i18n.t(`fitting.conditions.ammoKind.${kind}`),
        children: AMMO_PROFILES.filter((entry) => entry.kind === kind).map((entry) =>
          option(`ammo:${entry.typeID}`),
        ),
      })),
    },
    ...(siteProfiles.value.length
      ? [
          {
            key: 'site',
            label: i18n.t('fitting.conditions.site.menu'),
            children: [
              ...siteProfiles.value.map(({ id }) => option(SITE_PREFIX + id)),
              {
                key: 'site-remove',
                label: i18n.t('fitting.conditions.site.remove'),
                children: siteProfiles.value.map(({ id }) => ({
                  key: REMOVE_PREFIX + SITE_PREFIX + id,
                  label: damageLabel(SITE_PREFIX + id),
                })),
              },
            ],
          },
        ]
      : []),
    option('custom'),
  ];
});

const damageMenuProps = () => ({ style: 'max-height: 60vh' });

// 上次选的是弹药预设时，挂载后把名称读回来
onMounted(() => {
  if (damagePreset.value.startsWith('ammo:')) {
    void loadAmmoNames();
  }
});

/** 没手动选过时跟随装配：显示维修量最大的那一层 */
const chosenRepairLayer = ref<RepairLayer>();
const repairLayer = computed(
  () => chosenRepairLayer.value ?? dominantRepairLayer(shown.value.repairs, defenseUnit.unit.value),
);
const showCustomDamage = ref(false);

const repairLabel = computed(
  () => repairOptions.value.find((option) => option.key === repairLayer.value)?.label ?? '',
);

const onRepairLayer = (value: string) => {
  chosenRepairLayer.value = value as RepairLayer;
};

const onDamagePreset = (value: string) => {
  if (value.startsWith(REMOVE_PREFIX)) {
    dropSiteProfile(value.slice(REMOVE_PREFIX.length));
    return;
  }
  setDamagePreset(value);
  showCustomDamage.value = value === 'custom';
};

const repairOptions = computed(() => [
  { key: 'shield', label: i18n.t('fitting.window.repairShield') },
  { key: 'armor', label: i18n.t('fitting.window.repairArmor') },
  { key: 'hull', label: i18n.t('fitting.window.repairStructure') },
  { key: 'passiveShield', label: i18n.t('fitting.window.repairPassiveShield') },
]);

const resists = (layer: 'shield' | 'armor' | 'hull') =>
  DAMAGE_TYPES.map((damage) => {
    const exact = (stats: FitStats) => resistance(stats.resonance[layer][damage.key]) * 100;
    const percent = (stats: FitStats) => Math.round(exact(stats));
    const value = percent(shown.value);
    const before = percent(props.stats);
    return {
      key: damage.key,
      width: `${value}%`,
      text: `${value} %`,
      exact: `${fixedNumber(exact(shown.value), 2)}%`,
      tone: toneOf({ text: `${value}`, score: value }, { text: `${before}`, score: before }),
    };
  });

/** 一层的血量：有效值按这一层自己的抗性算 */
const hpOf = (layer: 'shield' | 'armor' | 'hull') => {
  const unit = defenseUnit.unit.value;
  const read = (stats: FitStats) => {
    const score = unit === 'ehp' ? stats.ehp[layer] : stats[`${layer}Hp`];
    return { text: `${wholeNumber(score)} ${unit}`, score };
  };
  const now = read(shown.value);
  return { hp: now.text, tone: toneOf(now, read(props.stats)) };
};

const layers = computed(() => [
  {
    key: 'shield',
    art: 'shieldhp',
    label: i18n.t('fitting.stats.shield'),
    ...hpOf('shield'),
    resists: resists('shield'),
  },
  {
    key: 'armor',
    art: 'armorhp',
    label: i18n.t('fitting.stats.armor'),
    ...hpOf('armor'),
    resists: resists('armor'),
  },
  {
    key: 'hull',
    art: 'structurehp',
    label: i18n.t('fitting.stats.hull'),
    ...hpOf('hull'),
    resists: resists('hull'),
  },
]);

const repairOf = (stats: FitStats) => {
  const unit = defenseUnit.unit.value;
  const score = stats.repairs[repairLayer.value][unit];
  const text = score <= 0 ? i18n.t('fitting.panel.noRepair') : `${fixedNumber(score, 1)} ${unit}/s`;
  return { text, score };
};
const repairText = computed(() => repairOf(shown.value).text);
const repairTone = computed(() => toneOf(repairOf(shown.value), repairOf(props.stats)));

const securityLabel = (level: SecurityLevel): string =>
  i18n.t(`fitting.structure.securityLevel.${level}`);
const securityOptions = computed<DropdownOption[]>(() =>
  SECURITY_LEVELS.map((key) => ({ key, label: securityLabel(key) })),
);
const onSecurity = (level: SecurityLevel) => {
  conditions.structureSecurity.value = level;
};

interface Row {
  key: string;
  label: string;
  value: string;
  /** 接在数值后面、不跟着变色的部分 */
  tail?: string;
  /** 比较好坏用，越大越好；没有就不变色 */
  score?: number;
  tone?: Tone;
  wide?: boolean;
  danger?: boolean;
  hint?: string;
  sensor?: FitStats['sensorType'];
}

interface Group {
  key: string;
  title: string;
  summary: string;
  score?: number;
  tone?: Tone;
  danger?: boolean;
  success?: boolean;
  rows: Row[];
}

/** 开着的模块带来的限制（攻城、诱导力场、末日等）；没有限制时不显示这一行 */
const restrictionRows = (stats: FitStats): Row[] => {
  const restrictions = stats.restrictions;
  if (!restrictions) {
    return [];
  }
  const flags = (['warp', 'dock', 'tether', 'cloak', 'assistance', 'ewarImmune'] as const)
    .filter((key) => restrictions[key])
    .map((key) => i18n.t(`fitting.rows.restriction.${key}`));
  const { noJumpOrCloak, immobile } = restrictions.afterFire;
  if (noJumpOrCloak > 0 || immobile > 0) {
    flags.push(
      i18n.t('fitting.rows.restriction.afterFire', {
        noJump: wholeNumber(noJumpOrCloak),
        immobile: wholeNumber(immobile),
      }),
    );
  }
  return flags.length > 0
    ? [
        {
          key: 'restrictions',
          label: i18n.t('fitting.rows.restrictions'),
          value: flags.join(i18n.t('fitting.rows.restriction.separator')),
          hint: i18n.t('fitting.rows.restrictionsHint'),
          wide: true,
          danger: true,
        },
      ]
    : [];
};

/** 括号里是计入换弹时间的 DPS */
const dpsText = (burst: number, sustained: number): string =>
  `${fixedNumber(burst, 1)} (${fixedNumber(sustained, 1)}) dps`;

/** Upwell 建筑：功率状态、服务模块燃料、所选安全等级下不能上线的装备 */
const structureGroups = (stats: FitStats): Group[] => {
  const structure = stats.structure;
  if (!structure) {
    return [];
  }
  const { fullPower, fuelPerHour, fuelToOnline, securityBlocked } = structure;
  const blocks = (value: number) => fixedNumber(value, 2);
  const rows: Row[] = [
    {
      key: 'fuelPerHour',
      label: i18n.t('fitting.structure.fuelPerHour'),
      value: blocks(fuelPerHour),
      hint: i18n.t('fitting.structure.fuelHint'),
    },
    {
      key: 'fuelPerMonth',
      label: i18n.t('fitting.structure.fuelPerMonth'),
      value: wholeNumber(fuelPerHour * 720),
      hint: i18n.t('fitting.structure.fuelHint'),
    },
    {
      key: 'fuelToOnline',
      label: i18n.t('fitting.structure.fuelToOnline'),
      value: blocks(fuelToOnline),
    },
  ];
  if (props.core) {
    const { installed } = props.core;
    rows.push({
      key: 'core',
      label: i18n.t('fitting.structure.core'),
      value: i18n.t(`fitting.structure.${installed ? 'coreInstalled' : 'coreMissing'}`),
      hint: i18n.t('fitting.structure.coreHint'),
      danger: !installed,
    });
  }
  if (securityBlocked > 0) {
    rows.push({
      key: 'securityBlocked',
      label: i18n.t('fitting.structure.blocked'),
      value: String(securityBlocked),
      hint: i18n.t('fitting.structure.blockedHint'),
      wide: true,
      danger: true,
    });
  }
  return [
    {
      key: 'structure',
      title: i18n.t('fitting.structure.title'),
      summary: i18n.t(`fitting.structure.${fullPower ? 'fullPower' : 'lowPower'}`),
      danger: !fullPower,
      success: fullPower,
      rows,
    },
  ];
};

/** 建筑不会动，也没有无人机 */
const SHIP_ONLY_GROUPS = new Set(['navigation', 'drones']);

const groupsOf = (stats: FitStats): Group[] => {
  const cap = stats.capacitor;
  const capState = capacitorStatus(cap);
  const rechargeSeconds = cap.rechargeRate / 1000;
  const totalDps = stats.weaponDps + stats.droneDps + stats.fighterDps;
  const totalHp =
    defenseUnit.unit.value === 'ehp'
      ? stats.ehp.total
      : stats.shieldHp + stats.armorHp + stats.hullHp;
  const percent = capDeltaPercent(cap.delta, cap.capacity, rechargeSeconds);

  const all: Group[] = [
    ...structureGroups(stats),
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
          value: `${fixedNumber(cap.capacity, 1)} GJ`,
          tail: ` / ${minutesSeconds(rechargeSeconds)}`,
          score: cap.capacity,
          wide: true,
        },
        {
          key: 'delta',
          label: i18n.t('fitting.panel.delta'),
          value: `Δ ${fixedNumber(cap.delta, 1)} GJ/s (${signedPercent(percent).replace('+', '')})`,
          score: cap.delta,
          wide: true,
          danger: cap.delta < 0,
        },
      ],
    },
    {
      key: 'attack',
      title: i18n.t('fitting.panel.attack'),
      summary: dpsText(totalDps, stats.withReload.total),
      score: totalDps,
      rows: [
        {
          key: 'weaponDps',
          label: i18n.t('fitting.rows.weaponDps'),
          value: dpsText(stats.weaponDps, stats.withReload.weapon),
          score: stats.weaponDps,
          hint: i18n.t('fitting.rows.reloadHint'),
        },
        {
          key: 'volley',
          label: i18n.t('fitting.panel.volley'),
          value: `${wholeNumber(stats.weaponVolley)} hp`,
          score: stats.weaponVolley,
        },
        // 铁骑舰载机并入无人机一项，悬停里分开写；建筑只有装了舰载机才有这一项
        ...(stats.structure && !stats.fighterDps
          ? []
          : [
              {
                key: 'droneDps',
                label: i18n.t('fitting.rows.droneDps'),
                value: stats.fighterDps
                  ? dpsText(
                      stats.droneDps + stats.fighterDps,
                      stats.droneDps + stats.withReload.fighter,
                    )
                  : `${fixedNumber(stats.droneDps, 1)} dps`,
                score: stats.droneDps + stats.fighterDps,
                hint: stats.fighterDps
                  ? `${i18n.t('fitting.rows.fighterDps')} ${dpsText(stats.fighterDps, stats.withReload.fighter)} · ${i18n.t('fitting.rows.reloadHint')}`
                  : undefined,
              },
            ]),
      ],
    },
    {
      key: 'defense',
      title: i18n.t('fitting.panel.defense'),
      summary: `${wholeNumber(totalHp)} ${defenseUnit.unit.value}`,
      score: totalHp,
      rows: [],
    },
    {
      key: 'locking',
      title: i18n.t('fitting.panel.locking'),
      summary: distanceKm(stats.maxTargetRange),
      score: stats.maxTargetRange,
      rows: [
        {
          key: 'sensor',
          label: i18n.t('fitting.rows.sensor'),
          value: fixedNumber(stats.scanStrength, 2),
          score: stats.scanStrength,
          sensor: stats.sensorType,
        },
        {
          key: 'scanRes',
          label: i18n.t('fitting.rows.scanRes'),
          value: `${wholeNumber(stats.scanResolution)} mm`,
          score: stats.scanResolution,
        },
        {
          key: 'signature',
          label: i18n.t('fitting.rows.signature'),
          value: `${wholeNumber(stats.signatureRadius)} m`,
          score: -stats.signatureRadius,
        },
        {
          key: 'maxTargets',
          label: i18n.t('fitting.rows.maxTargets'),
          value: `${wholeNumber(stats.maxTargets)}x`,
          score: stats.maxTargets,
        },
      ],
    },
    {
      key: 'navigation',
      title: i18n.t('fitting.panel.navigation'),
      summary: speedMs(stats.maxSpeed),
      score: stats.maxSpeed,
      rows: [
        {
          key: 'mass',
          label: i18n.t('fitting.panel.mass'),
          value:
            massUnit.unit.value === 't'
              ? `${fixedNumber(stats.mass / 1000, 2)} t`
              : `${wholeNumber(stats.mass)} kg`,
          score: -stats.mass,
          hint: i18n.t('fitting.panel.toggleMass'),
        },
        {
          key: 'inertia',
          label: i18n.t('fitting.panel.inertia'),
          value: multiplier(stats.inertia),
          score: -stats.inertia,
        },
        {
          key: 'warp',
          label: i18n.t('fitting.panel.warp'),
          value: `${fixedNumber(stats.navigation.warpSpeed, 2)} AU/s`,
          score: stats.navigation.warpSpeed,
        },
        {
          key: 'align',
          label: i18n.t('fitting.rows.align'),
          value: seconds2(stats.alignTime),
          score: -stats.alignTime,
        },
        ...restrictionRows(stats),
      ],
    },
    {
      key: 'drones',
      title: i18n.t('fitting.drones'),
      summary: `${fixedNumber(stats.droneDps + stats.fighterDps, 1)} dps`,
      score: stats.droneDps + stats.fighterDps,
      rows: [
        {
          key: 'bandwidth',
          label: i18n.t('fitting.panel.bandwidth'),
          value: `${wholeNumber(stats.drones.bandwidthUsed)}/${wholeNumber(stats.drones.bandwidth)} Mbit/sec`,
          score: stats.drones.bandwidth - stats.drones.bandwidthUsed,
          danger: stats.drones.bandwidthUsed > stats.drones.bandwidth,
        },
        {
          key: 'bay',
          label: i18n.t('fitting.panel.bay'),
          value: `${fixedNumber(stats.drones.bayCapacity, 1)} m³`,
          score: stats.drones.bayCapacity,
        },
        {
          key: 'active',
          label: i18n.t('fitting.panel.active'),
          value: `${wholeNumber(stats.drones.active)} ${i18n.t('fitting.panel.activeSuffix')}`,
        },
      ],
    },
  ];
  return stats.structure ? all.filter((group) => !SHIP_ONLY_GROUPS.has(group.key)) : all;
};

const groups = computed<Group[]>(() => {
  const now = groupsOf(shown.value);
  if (!props.preview) {
    return now;
  }
  const before = new Map(groupsOf(props.stats).map((group) => [group.key, group]));
  return now.map((group) => {
    const old = before.get(group.key);
    return {
      ...group,
      tone: toneOf(
        { text: group.summary, score: group.score },
        old && { text: old.summary, score: old.score },
      ),
      rows: group.rows.map((row) => {
        const was = old?.rows.find((entry) => entry.key === row.key);
        return {
          ...row,
          tone: toneOf(
            { text: row.value, score: row.score },
            was && { text: was.value, score: was.score },
          ),
        };
      }),
    };
  });
});
</script>

<style scoped>
/* 点一下换单位的数值：看起来还是普通数值，指着时才提示可以点 */
.stats-unit {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: inherit;
  cursor: pointer;
}

.stats-unit:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.stats-layer-hp {
  display: flex;
  align-items: center;
  gap: inherit;
}

.stats-group-open {
  display: flex;
  flex: 1;
  align-items: center;
  gap: inherit;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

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
  font-size: var(--t-sm);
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
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  align-items: baseline;
  gap: var(--s3);
  min-width: 0;
  padding: 3px 0;
}

.stats-cell.is-wide {
  grid-column: 1 / -1;
}

.stats-icon {
  flex: none;
  align-self: center;
  width: 18px;
  height: 18px;
  margin-right: -2px;
}

.stats-label {
  color: var(--dim);
  font-size: var(--t-xs);
  white-space: nowrap;
}

/* 只给读屏和悬停用 */
.stats-label.is-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.stats-capacitor {
  display: flex;
  align-items: center;
  gap: var(--s4);
}

.stats-capacitor-lines {
  flex: 1;
  min-width: 0;
}

.stats-capacitor .stats-cell {
  padding: 1px 0;
}

.stats-capacitor .stats-value {
  margin-left: 0;
}

.stats-label.is-hidden ~ .stats-value {
  margin-left: 0;
}

.stats-value {
  margin-left: auto;
  color: var(--text);
  font-size: var(--t-md);
  white-space: nowrap;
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
  flex-wrap: wrap;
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
  white-space: nowrap;
}

.stats-repair-label:hover {
  color: var(--accent);
}

.stats-repair-value {
  white-space: nowrap;
}

.stats-repair-value:hover {
  color: var(--accent);
}

.stats-profile-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 156px;
  align-items: center;
  gap: var(--s4);
  margin-bottom: 4px;
}

.stats-profile-control {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.stats-profile-select {
  width: 128px;
}

.stats-profile-select {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 2px 8px;
  border: 1px solid rgba(150, 190, 215, 0.32);
  border-radius: 3px;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.stats-security {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.stats-reactive {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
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

/* 预览里变好、变差的数值（颜色取自游戏截图） */
.is-better,
.stats-resist.is-better {
  color: var(--fw-better, #7fc04a);
}

.is-worse,
.stats-resist.is-worse {
  color: var(--fw-worse, #f0453c);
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
