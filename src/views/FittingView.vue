<template>
  <div class="eve-window fitting-window">
    <header class="eve-titlebar">
      <span class="eve-mark">◈</span>
      <h1>{{ i18n.t('fitting.title') }}</h1>
      <span class="eve-tab is-muted">Personalization</span>
      <span class="eve-spacer"></span>
      <RouterLink class="eve-title-link" :to="{ name: 'fitting-editor' }">
        {{ i18n.t('fitting.editor.title') }}
      </RouterLink>
    </header>

    <div class="fitting-eve-layout">
      <aside class="eve-pane eve-left">
        <div class="eve-tabs">
          <button type="button" class="eve-tab">Hulls &amp; Fits</button>
          <button type="button" class="eve-tab is-active">Modules</button>
          <button type="button" class="eve-tab">Charges</button>
        </div>

        <div class="eve-search">
          <n-input v-model:value="itemFilter" size="small" placeholder="Search" clearable />
        </div>

        <div class="eve-browser">
          <div v-for="group in filteredSlotGroups" :key="group.key" class="eve-tree">
            <div class="eve-tree-head">
              <span>{{ group.title }}</span>
              <span class="eve-tree-count">{{ group.items.length }}</span>
            </div>
            <div v-for="item in group.items" :key="item.key" class="eve-tree-row">
              <TypeImage v-if="item.typeID" :typeid="item.typeID" class="eve-tree-icon" />
              <span class="eve-tree-name">{{ item.name }}</span>
              <span v-if="item.charge" class="eve-tree-charge">+ {{ item.charge }}</span>
              <span v-if="item.count > 1" class="eve-tree-charge">× {{ item.count }}</span>
            </div>
          </div>
          <div v-if="filteredItemCount === 0" class="eve-empty">No modules</div>
        </div>

        <div class="eve-left-foot">
          <button type="button" class="eve-button is-primary" :disabled="engineStatus !== 'ready'" @click="parse">
            {{ engineStatus === 'loading' ? `${engineProgress}%` : 'Fit Ship' }}
          </button>
          <RouterLink class="eve-button" :to="{ name: 'fitting-editor' }">Save As…</RouterLink>
          <RouterLink class="eve-button" :to="{ name: 'fitting-editor' }">Browse</RouterLink>
        </div>

        <details class="eve-import" :open="!fit">
          <summary>{{ i18n.t('fitting.placeholderShort') }}</summary>
          <n-input
            v-model:value="text"
            type="textarea"
            :rows="8"
            :placeholder="i18n.t('fitting.placeholder')"
            :disabled="loading"
          />
        </details>
      </aside>

      <main class="eve-bay">
        <div class="eve-bay-head">
          <span class="eve-fit-name">{{ fit?.fitName || i18n.t('fitting.assembly') }}</span>
          <span class="eve-warn" :class="{ 'is-bad': warningCount > 0 }">▲ {{ warningCount }}</span>
          <span class="eve-spacer"></span>
          <span class="eve-ship-name">{{ fit?.shipName }}</span>
        </div>

        <div class="eve-orbit">
          <div class="eve-orbit-ring is-outer"></div>
          <div class="eve-orbit-ring is-inner"></div>
          <div class="eve-ship-render">
            <TypeRender v-if="shipTypeID" :typeid="shipTypeID" :size="512" />
            <span v-else class="eve-empty">EFT → Fit Ship</span>
          </div>
          <button
            v-for="slot in ringSlots"
            :key="slot.key"
            type="button"
            class="eve-slot-icon"
            :class="`is-${slot.kind}`"
            :style="slot.style"
            :title="slot.name"
          >
            <TypeImage v-if="slot.typeID" :typeid="slot.typeID" class="eve-slot-image" />
            <span v-else class="eve-slot-plus">+</span>
          </button>
        </div>

        <div class="eve-bay-foot">
          <div class="eve-meter">
            <span>CPU</span>
            <b :class="{ 'is-bad': resourceOver.cpu }">{{ cpuText }}</b>
          </div>
          <div class="eve-meter">
            <span>Power Grid</span>
            <b :class="{ 'is-bad': resourceOver.power }">{{ powerText }}</b>
          </div>
          <div class="eve-meter">
            <span>Calibration</span>
            <b :class="{ 'is-bad': resourceOver.calibration }">{{ calibrationText }}</b>
          </div>
          <div class="eve-meter">
            <span>Drones</span>
            <b>{{ droneText }}</b>
          </div>
        </div>

        <div v-if="engineStatus === 'loading'" class="eve-engine-status">
          {{ i18n.t(`fitting.engine.${engineStage}`) }} — {{ engineProgress }}%
        </div>
        <div v-else-if="engineStatus === 'error' || engineError" class="eve-engine-status is-bad">
          {{ engineError }}
          <button type="button" class="eve-button" @click="loadEngine">{{ i18n.t('fitting.retry') }}</button>
        </div>
        <div v-if="error" class="eve-engine-status is-bad">{{ error }}</div>

        <details class="eve-options">
          <summary>{{ i18n.t('fitting.options') }}</summary>

          <div class="fitting-skills">
            <span class="fitting-skills-label">{{ i18n.t('fitting.skills.label') }}</span>
            <n-radio-group :value="skillStore.preset" size="small" @update:value="skillStore.setPreset">
              <n-radio-button value="all0">{{ i18n.t('fitting.skills.all0') }}</n-radio-button>
              <n-radio-button value="all5">{{ i18n.t('fitting.skills.all5') }}</n-radio-button>
              <n-radio-button value="custom">{{ i18n.t('fitting.skills.custom') }}</n-radio-button>
            </n-radio-group>
            <span class="fitting-esi-skills">
              <n-input v-model:value="esiSkillToken" size="tiny" type="password" :placeholder="i18n.t('fitting.editor.esi.token')" />
              <n-input-number v-model:value="esiSkillCharacterID" size="tiny" :placeholder="i18n.t('fitting.editor.esi.character')" />
              <n-button size="tiny" :loading="esiSkillLoading" @click="importEsiSkills">
                {{ i18n.t('fitting.skills.importEsi') }}
              </n-button>
            </span>
            <span v-if="esiSkillMessage" class="fitting-status">{{ esiSkillMessage }}</span>
          </div>

          <div v-if="skillStore.preset === 'custom'" class="fitting-skill-editor">
            <n-input v-model:value="skillQuery" size="small" :placeholder="i18n.t('fitting.skills.search')" />
            <div class="fitting-skill-list">
              <div v-for="skill in filteredSkills" :key="skill.typeID" class="fitting-skill-row">
                <span class="fitting-skill-name">{{ skill.name }}</span>
                <n-input-number
                  :value="levelOf(skill.typeID)"
                  :min="0"
                  :max="5"
                  size="tiny"
                  @update:value="(value: number | null) => skillStore.setLevel(skill.typeID, value ?? 0)"
                />
              </div>
            </div>
          </div>

          <details v-if="fit" class="fitting-conditions" open>
            <summary>{{ i18n.t('fitting.conditions.title') }}</summary>
            <div class="fitting-conditions-body">
              <label class="fitting-condition">
                <span>{{ i18n.t('fitting.conditions.damage') }}</span>
                <n-select :value="damagePreset" :options="damagePresetOptions" size="small" @update:value="setDamagePreset" />
              </label>

              <div class="fitting-damage-sliders">
                <label v-for="type in ['em', 'thermal', 'kinetic', 'explosive']" :key="type">
                  <span>{{ i18n.t(`fitting.conditions.${type}`) }} {{ Math.round((damage[type] ?? 0) * 100) }}%</span>
                  <n-slider
                    :value="Math.round((damage[type] ?? 0) * 1000)"
                    :min="0"
                    :max="1000"
                    :step="10"
                    @update:value="(value: number) => setDamageShare(type, value / 10)"
                  />
                </label>
              </div>

              <label class="fitting-condition">
                <span>{{ i18n.t('fitting.conditions.reactive') }}</span>
                <n-switch v-model:value="reactiveAdapt" size="small" />
              </label>

              <label class="fitting-condition">
                <span>{{ i18n.t('fitting.conditions.security') }}</span>
                <n-select :value="security" :options="securityOptions" size="small" @update:value="(value: SecurityLevel) => (security = value)" />
              </label>

              <label class="fitting-condition fitting-condition-wide">
                <span>{{ i18n.t('fitting.conditions.sideEffects') }}</span>
                <n-input v-model:value="sideEffectText" size="small" placeholder="2735, 2745" />
                <small class="fitting-condition-hint">{{ i18n.t('fitting.conditions.sideEffectsHint') }}</small>
              </label>

              <div v-if="droneItems.length > 0" class="fitting-condition fitting-condition-wide">
                <span>{{ i18n.t('fitting.conditions.drones') }}</span>
                <div v-for="drone in droneItems" :key="drone.typeID" class="fitting-drone-row">
                  <span class="fitting-skill-name">{{ drone.name }}</span>
                  <n-input-number
                    :value="activeDrones[drone.typeID ?? 0] ?? 0"
                    :min="0"
                    :max="drone.count"
                    size="tiny"
                    @update:value="(value: number | null) => setDroneActive(drone.typeID ?? 0, value ?? 0)"
                  />
                </div>
              </div>
            </div>
          </details>
        </details>
      </main>

      <aside class="eve-pane eve-right">
        <GameStatsPanel v-if="engineStats" :stats="engineStats" />
        <div v-else class="eve-empty eve-right-empty">{{ i18n.t('fitting.baseOnly') }}</div>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  findTypeByExactName,
  getType,
  getTypeDogma,
  pickLocale,
} from '@/api/sde';
import { parseEft, type EftFit } from '@/tools/fitting/eft';
import type { FitStats, EsfConditions } from '@/tools/fitting/engine/esf';
import { getEngineClient } from '@/tools/fitting/engine/client';
import { fetchCharacterSkills, esiSkillsToLevels } from '@/api/esi/character';
import type { FitItem, Slot } from '@eveshipfit/dogma-engine';
import { moduleSlotKind } from '@/tools/fitting/slots';
import TypeImage from '@/components/Type/TypeImage.vue';
import TypeRender from '@/components/Type/TypeRender.vue';
import GameStatsPanel from '@/components/Fitting/GameStatsPanel.vue';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useSkillStore } from '@/stores/SkillStore';

type SlotGroupKey = 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'unknown';

interface DisplayItem {
  key: string;
  name: string;
  typeID?: number;
  charge?: string;
  mutation?: boolean;
  count: number;
}

const i18n = useI18n();
const langStore = useLanguageStore();
const skillStore = useSkillStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const text = ref('');
const loading = ref(false);
const error = ref<string>();
const fit = ref<EftFit>();
const shipTypeID = ref<number>();
const groups = ref<Map<SlotGroupKey, DisplayItem[]>>(new Map());
const droneItems = ref<DisplayItem[]>([]);
const implantItems = ref<DisplayItem[]>([]);
const boosterItems = ref<DisplayItem[]>([]);
const cargoItems = ref<DisplayItem[]>([]);

const engineStatus = ref<'loading' | 'ready' | 'error'>('loading');
const engineStage = ref<'engine' | 'data' | 'init'>('engine');
const engineProgress = ref(0);
const engineError = ref<string>();
const engineStats = ref<FitStats>();
const engineItemsRef = ref<FitItem[]>([]);
const skillQuery = ref('');
const skillNames = ref<Map<number, string>>(new Map());
const esiSkillToken = ref('');
const esiSkillCharacterID = ref<number>();
const esiSkillLoading = ref(false);
const esiSkillMessage = ref<string>();

type DamagePreset = 'uniform' | 'em' | 'thermal' | 'kinetic' | 'explosive' | 'custom';
type SecurityLevel = 'high_sec' | 'low_sec' | 'null_sec' | 'wormhole';

const DAMAGE_PRESETS: Record<Exclude<DamagePreset, 'custom'>, Record<string, number>> = {
  uniform: { em: 0.25, thermal: 0.25, kinetic: 0.25, explosive: 0.25 },
  em: { em: 1, thermal: 0, kinetic: 0, explosive: 0 },
  thermal: { em: 0, thermal: 1, kinetic: 0, explosive: 0 },
  kinetic: { em: 0, thermal: 0, kinetic: 1, explosive: 0 },
  explosive: { em: 0, thermal: 0, kinetic: 0, explosive: 1 },
};

const damagePreset = ref<DamagePreset>('uniform');
const damage = ref<Record<string, number>>({ ...DAMAGE_PRESETS.uniform });
const reactiveAdapt = ref(true);
const security = ref<SecurityLevel>('high_sec');
const sideEffectText = ref('');
const activeDrones = ref<Record<number, number>>({});

const restoreConditions = () => {  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    const raw = localStorage.getItem('fitting-conditions');
    if (!raw) {
      return;
    }
    const parsed = JSON.parse(raw) as {
      damagePreset?: DamagePreset;
      damage?: Record<string, number>;
      reactiveAdapt?: boolean;
      security?: SecurityLevel;
      sideEffectText?: string;
      activeDrones?: Record<string, number>;
    };
    if (parsed.damagePreset) damagePreset.value = parsed.damagePreset;
    if (parsed.damage) damage.value = { ...damage.value, ...parsed.damage };
    if (typeof parsed.reactiveAdapt === 'boolean') reactiveAdapt.value = parsed.reactiveAdapt;
    if (parsed.security) security.value = parsed.security;
    if (typeof parsed.sideEffectText === 'string') sideEffectText.value = parsed.sideEffectText;
    if (parsed.activeDrones) {
      activeDrones.value = Object.fromEntries(
        Object.entries(parsed.activeDrones).map(([id, count]) => [Number(id), Number(count)]),
      );
    }
  } catch {
    // 忽略损坏的本地存储
  }
};

const saveConditions = () => {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(
      'fitting-conditions',
      JSON.stringify({
        damagePreset: damagePreset.value,
        damage: damage.value,
        reactiveAdapt: reactiveAdapt.value,
        security: security.value,
        sideEffectText: sideEffectText.value,
        activeDrones: activeDrones.value,
      }),
    );
  } catch {
    // 忽略存储错误
  }
};

const setDamagePreset = (preset: DamagePreset) => {
  damagePreset.value = preset;
  if (preset !== 'custom') {
    damage.value = { ...DAMAGE_PRESETS[preset] };
  }
};

const damageProfile = computed(() => ({
  em: Number(damage.value.em ?? 0),
  thermal: Number(damage.value.thermal ?? 0),
  kinetic: Number(damage.value.kinetic ?? 0),
  explosive: Number(damage.value.explosive ?? 0),
}));

const sideEffectIDs = computed(() =>
  sideEffectText.value
    .split(/[,\s]+/)
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isFinite(value) && value > 0),
);

const setDamageShare = (type: string, percent: number | null) => {
  damage.value = { ...damage.value, [type]: Math.max(0, Math.min(100, percent ?? 0)) / 100 };
  damagePreset.value = 'custom';
};

const setDroneActive = (typeID: number, count: number) => {
  activeDrones.value = { ...activeDrones.value, [typeID]: Math.max(0, Math.round(count)) };
};

const damagePresetOptions = computed(() =>
  [
    ['uniform', 'uniform'],
    ['em', 'em'],
    ['thermal', 'thermal'],
    ['kinetic', 'kinetic'],
    ['explosive', 'explosive'],
    ['custom', 'custom'],
  ].map(([value, key]) => ({ value, label: i18n.t(`fitting.conditions.${key}`) })),
);

const securityOptions = computed(() =>
  [
    ['high_sec', 'high'],
    ['low_sec', 'low'],
    ['null_sec', 'null'],
    ['wormhole', 'wormhole'],
  ].map(([value, key]) => ({ value, label: i18n.t(`fitting.conditions.${key}`) })),
);

let fittingIndex: Map<number, number> | null = null;

const loadFittingIndex = async () => {
  if (fittingIndex) {
    return fittingIndex;
  }
  const response = await fetch(`${import.meta.env.BASE_URL}sde/fitting-index.json`);
  if (!response.ok) {
    throw new Error('fitting index missing, run npm run sde:index');
  }
  const data = (await response.json()) as { types: [number, number, number, number, number][] };
  fittingIndex = new Map(data.types.map((row) => [row[0], row[1]]));
  return fittingIndex;
};

const loadSkills = async () => {
  await skillStore.ensureSkillIDs().catch(() => undefined);
  if (skillNames.value.size > 0) {
    return;
  }
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}sde/types-search.json`);
    if (!response.ok) {
      return;
    }
    const data = (await response.json()) as { types: [number, string, string, number, number][] };
    const skillSet = new Set(skillStore.skillIDs);
    const names = new Map<number, string>();
    for (const row of data.types) {
      if (skillSet.has(row[0])) {
        names.set(row[0], pickLocale({ en: row[1], zh: row[2] }, lang.value));
      }
    }
    skillNames.value = names;
  } catch {
    // 名称加载失败时退回 typeID
  }
};

const filteredSkills = computed(() => {
  const query = skillQuery.value.trim().toLowerCase();
  const rows = skillStore.skillIDs
    .map((id) => ({ typeID: id, name: skillNames.value.get(id) ?? String(id) }))
    .filter((row) => !query || row.name.toLowerCase().includes(query));
  return rows.slice(0, 40);
});

const levelOf = (skillID: number): number => skillStore.custom[skillID] ?? 0;

const loadEngine = async () => {
  engineStatus.value = 'loading';
  engineError.value = undefined;
  engineProgress.value = 0;
  try {
    await getEngineClient().init((stage) => {
      engineStage.value = stage;
      engineProgress.value = stage === 'engine' ? 33 : stage === 'data' ? 66 : 100;
    });
    engineProgress.value = 100;
    engineStatus.value = 'ready';
  } catch (err) {
    engineStatus.value = 'error';
    engineError.value = err instanceof Error ? err.message : String(err);
  }
};

const slotTitle = (key: SlotGroupKey): string => i18n.t(`fitting.slots.${key}`);

const slotGroups = computed(() =>
  (['high', 'mid', 'low', 'rig', 'subsystem', 'unknown'] as SlotGroupKey[]).map((key) => ({
    key,
    title: slotTitle(key),
    items: groups.value.get(key) ?? [],
  })),
);

const otherGroups = computed(() => [
  { key: 'drones', title: i18n.t('fitting.drones'), items: droneItems.value },
  { key: 'implants', title: i18n.t('fitting.implants'), items: implantItems.value },
  { key: 'boosters', title: i18n.t('fitting.boosters'), items: boosterItems.value },
  { key: 'cargo', title: i18n.t('fitting.cargo'), items: cargoItems.value },
]);

const itemFilter = ref('');

const filteredSlotGroups = computed(() => {
  const query = itemFilter.value.trim().toLowerCase();
  return [...slotGroups.value, ...otherGroups.value]
    .map((group) => ({
      ...group,
      items: query
        ? group.items.filter((item) => item.name.toLowerCase().includes(query))
        : group.items,
    }))
    .filter((group) => group.items.length > 0);
});

const filteredItemCount = computed(() =>
  filteredSlotGroups.value.reduce((sum, group) => sum + group.items.length, 0),
);

const ringSlots = computed(() => {
  const list = slotGroups.value
    .flatMap((group) => group.items.map((item) => ({ ...item, kind: group.key })))
    .slice(0, 14);
  const count = Math.max(list.length, 10);

  return list.map((item, index) => {
    const angle = (index / count) * 360 - 90;
    return {
      ...item,
      key: `ring-${item.key}`,
      style: {
        transform: `rotate(${angle}deg) translate(258px) rotate(${-angle}deg)`,
      },
    };
  });
});

const resourceOver = computed(() => {
  const stats = engineStats.value;
  return {
    cpu: Boolean(stats && stats.cpuUsed > stats.cpuOutput),
    power: Boolean(stats && stats.powerUsed > stats.powerOutput),
    calibration: Boolean(stats && stats.calibrationUsed > stats.calibration),
  };
});

const warningCount = computed(
  () => Number(resourceOver.value.cpu) + Number(resourceOver.value.power) + Number(resourceOver.value.calibration),
);

const formatMeter = (value: number): string =>
  value.toLocaleString(lang.value, { maximumFractionDigits: 1 });

const cpuText = computed(() => {
  const stats = engineStats.value;
  return stats ? `${formatMeter(stats.cpuUsed)} / ${formatMeter(stats.cpuOutput)}` : '—';
});

const powerText = computed(() => {
  const stats = engineStats.value;
  return stats ? `${formatMeter(stats.powerUsed)} / ${formatMeter(stats.powerOutput)}` : '—';
});

const calibrationText = computed(() => {
  const stats = engineStats.value;
  return stats
    ? `${formatMeter(stats.calibrationUsed)} / ${formatMeter(stats.calibration)}`
    : '—';
});

const droneText = computed(() => {
  const stats = engineStats.value;
  return stats
    ? `${formatMeter(stats.drones.bandwidthUsed)} / ${formatMeter(stats.drones.bandwidth)} Mbit`
    : '—';
});

const resolveTypeID = async (name: string, cache: Map<string, number | undefined>) => {
  const key = name.toLowerCase();
  if (!cache.has(key)) {
    cache.set(key, await findTypeByExactName(name));
  }
  return cache.get(key);
};

const displayName = async (name: string, typeID: number | undefined): Promise<string> => {
  if (!typeID) {
    return name;
  }
  const type = await getType(typeID);
  return type ? pickLocale(type.name, lang.value) : name;
};

const parse = async () => {
  loading.value = true;
  error.value = undefined;

  try {
    const parsed = parseEft(text.value);
    fit.value = parsed;

    const index = await loadFittingIndex();
    const cache = new Map<string, number | undefined>();

    shipTypeID.value = await resolveTypeID(parsed.shipName, cache);
    if (shipTypeID.value) {
      // 基础属性由引擎计算，这里只保留类型 ID
    }

    const slotMap = new Map<SlotGroupKey, DisplayItem[]>();
    const drones: DisplayItem[] = [];
    const implants: DisplayItem[] = [];
    const boosters: DisplayItem[] = [];
    const cargo: DisplayItem[] = [];

    let itemIndex = 0;
    const engineItems: FitItem[] = [];
    const slotCounters: Record<string, number> = {};
    let implantIndex = 1;
    let boosterIndex = 1;

    for (const block of parsed.blocks) {
      for (const item of block) {
        const quantityMatch = /\s+x(\d+)$/i.exec(item.name);
        const lookupName = quantityMatch
          ? item.name.replace(/\s+x\d+$/i, '').trim()
          : item.name;
        const typeID = await resolveTypeID(lookupName, cache);
        const categoryID = typeID ? (index.get(typeID) ?? 0) : 0;
        const resolvedName = await displayName(lookupName, typeID);
        const mutation = item.mutationIndex
          ? parsed.mutations.find((entry) => entry.index === item.mutationIndex)
          : undefined;

        const baseItem: DisplayItem = {
          key: `item-${itemIndex++}`,
          name: resolvedName,
          typeID: typeID ?? undefined,
          charge: item.charge,
          mutation: Boolean(mutation),
          count: quantityMatch ? Number(quantityMatch[1]) : 1,
        };

        // `[Empty High slot]` 这类占位行：按名字归到对应槽位
        const emptySlot = /^\[Empty (\w+) slot\]$/i.exec(item.name);
        if (emptySlot) {
          const key = emptySlot[1]!.toLowerCase();
          const target = (
            key === 'high' || key === 'mid' || key === 'low' || key === 'rig' || key === 'subsystem'
              ? key
              : 'unknown'
          ) as SlotGroupKey;
          const list = slotMap.get(target) ?? [];
          list.push({ ...baseItem, name: i18n.t('fitting.emptySlot') });
          slotMap.set(target, list);
          continue;
        }

        if (categoryID === 18) {
          if (typeID) {
            engineItems.push({
              type_id: typeID,
              slot: { type: 'drone_bay' },
              quantity: baseItem.count,
              state: 'online',
            });
          }
          drones.push(baseItem);
          continue;
        }
        if (categoryID === 8) {
          if (typeID) {
            engineItems.push({
              type_id: typeID,
              slot: { type: 'cargo' },
              quantity: baseItem.count,
              state: 'offline',
            });
          }
          cargo.push(baseItem);
          continue;
        }
        if (categoryID === 20) {
          const isBooster = /booster|dose/i.test(item.name);
          if (typeID) {
            engineItems.push(
              isBooster
                ? {
                    type_id: typeID,
                    slot: { type: 'booster', index: boosterIndex++ },
                    state: 'online',
                  }
                : {
                    type_id: typeID,
                    slot: { type: 'implant', index: implantIndex++ },
                    state: 'online',
                  },
            );
          }
          (isBooster ? boosters : implants).push(baseItem);
          continue;
        }

        // 装备：按 dogma 效果判断槽位
        let slot: SlotGroupKey = 'unknown';
        if (typeID) {
          const dogma = await getTypeDogma(typeID);
          const effects = (dogma?.dogmaEffects ?? []).map((effect) => effect.effectID);
          slot = moduleSlotKind(effects) as SlotGroupKey;
        }

        if (typeID && slot !== 'unknown') {
          const engineKind = (
            slot === 'mid' ? 'medium' : slot
          ) as 'high' | 'medium' | 'low' | 'rig' | 'subsystem';
          const slotIndex = slotCounters[engineKind] ?? 0;
          slotCounters[engineKind] = slotIndex + 1;
          const chargeTypeID = item.charge
            ? await resolveTypeID(item.charge, cache)
            : undefined;

          engineItems.push({
            type_id: typeID,
            slot: { type: engineKind, index: slotIndex } as Slot,
            state: 'online',
            ...(chargeTypeID ? { charge: { type_id: chargeTypeID } } : {}),
          });
        }

        const list = slotMap.get(slot) ?? [];
        list.push(baseItem);
        slotMap.set(slot, list);
      }
    }

    groups.value = slotMap;
    droneItems.value = mergeDisplayCounts(drones);
    implantItems.value = mergeDisplayCounts(implants);
    boosterItems.value = mergeDisplayCounts(boosters);
    cargoItems.value = mergeDisplayCounts(cargo);

    const droneCounts: Record<number, number> = {};
    for (const drone of droneItems.value) {
      if (drone.typeID) {
        droneCounts[drone.typeID] = activeDrones.value[drone.typeID] ?? 0;
      }
    }
    activeDrones.value = droneCounts;

    if (engineStatus.value === 'ready' && shipTypeID.value) {
      engineItemsRef.value = engineItems;
      recalculateEngine();
    }
  } catch (err) {
    fit.value = undefined;
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

const mergeDisplayCounts = (items: DisplayItem[]): DisplayItem[] => {
  const merged = new Map<string, DisplayItem>();
  for (const item of items) {
    const existing = merged.get(item.name);
    if (existing) {
      existing.count += item.count;
    } else {
      merged.set(item.name, { ...item });
    }
  }
  return [...merged.values()];
};

const recalculateEngine = async () => {
  if (engineStatus.value !== 'ready' || !shipTypeID.value || !fit.value) {
    return;
  }
  try {
    const skills = { ...skillStore.skills };
    const conditions = {
      damageProfile: damageProfile.value,
      reactiveArmor: reactiveAdapt.value ? 'damage_profile' : 'do_not_adapt',
      security: security.value,
    } as EsfConditions;

    // 计算在 Web Worker 里跑：主线程只传 EFT / Fit 与条件，避免主线程加载 WASM
    const drones = Object.entries(activeDrones.value)
      .map(([typeID, count]) => ({ typeID: Number(typeID), count: Number(count) }))
      .filter((drone) => Number.isFinite(drone.typeID) && drone.count > 0);

    let boosterEffects: { typeID: number; effects: number[] }[] = [];
    if (sideEffectIDs.value.length > 0) {
      const booster = engineItemsRef.value.find((item) => item.slot.type === 'booster');
      if (booster) {
        boosterEffects = [{ typeID: booster.type_id, effects: sideEffectIDs.value }];
      }
    }

    const result = await getEngineClient().calculate({
      fit: {
        name: fit.value.fitName,
        ship: { type_id: shipTypeID.value },
        // Vue 的 reactive 代理不能 structured-clone，发送前转成纯数据
        items: JSON.parse(JSON.stringify(engineItemsRef.value)) as FitItem[],
      },
      eft: text.value,
      skills,
      environment: {
        damage_profile: conditions.damageProfile,
        reactive_armor: conditions.reactiveArmor,
        security: conditions.security,
      },
      drones,
      boosterEffects,
      validate: false,
    });
    engineStats.value = result.stats;
    engineError.value = undefined;
  } catch (err) {
    engineStats.value = undefined;
    engineError.value = err instanceof Error ? err.message : String(err);
    console.error('[fitting] calculation failed', err);
  }
};

watch(
  () => [damageProfile.value, reactiveAdapt.value, security.value, sideEffectText.value, activeDrones.value],
  () => {
    saveConditions();
    recalculateEngine();
  },
  { deep: true },
);

watch(
  () => skillStore.skills,
  () => recalculateEngine(),
  { deep: true },
);



const importEsiSkills = async () => {
  if (!esiSkillToken.value.trim() || !esiSkillCharacterID.value) {
    esiSkillMessage.value = i18n.t('fitting.editor.esi.needInput');
    return;
  }
  esiSkillLoading.value = true;
  esiSkillMessage.value = undefined;
  try {
    const skills = await fetchCharacterSkills(esiSkillCharacterID.value, esiSkillToken.value);
    const levels = esiSkillsToLevels(skills);
    skillStore.setSkills(levels);
    await recalculateEngine();
    esiSkillMessage.value = i18n.t('fitting.skills.imported', {
      count: Object.keys(levels).length,
    });
  } catch (err) {
    esiSkillMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    esiSkillLoading.value = false;
  }
};

onMounted(() => {
  restoreConditions();
  void loadEngine();
  void loadSkills();
});

</script>

<style scoped>
.fitting-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.fitting-actions {
  display: flex;
  align-items: center;
  gap: var(--s3);
}

.fitting-status {
  font-size: var(--t-sm);
  color: var(--muted);
}

.fitting-ship {
  display: flex;
  align-items: center;
  gap: var(--s4);
}

.fitting-grid {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr) 360px;
  gap: var(--s4);
  align-items: start;
}

.fitting-col {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}

.fitting-col-left .fitting-ship {
  flex-direction: column;
  align-items: flex-start;
  padding: var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
}

.fitting-col-right {
  position: sticky;
  top: var(--s3);
}

@media (max-width: 1180px) {
  .fitting-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .fitting-col-right {
    position: static;
  }
}

.fitting-ship h2 {
  margin: 0 0 var(--s1);
  font-size: var(--t-lg);
}

.fitting-meta {
  font-size: var(--t-sm);
  color: var(--muted);
}

.fitting-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: var(--s3);
}

.fitting-stat {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  padding: var(--s3);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  font-size: var(--t-sm);
  color: var(--muted);
}

.fitting-stat b {
  color: var(--text);
  font-size: var(--t-md);
}

.fitting-stat b.is-over {
  color: var(--danger, #d76a6a);
}

.fitting-group h3 {
  margin: 0 0 var(--s2);
  font-size: var(--t-md);
  display: flex;
  gap: var(--s2);
  align-items: baseline;
}

.fitting-count {
  color: var(--muted);
  font-size: var(--t-sm);
}

.fitting-empty {
  color: var(--muted);
  font-size: var(--t-sm);
}

.fitting-item {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) 0;
  border-top: 1px solid var(--line-soft);
}

.fitting-item-name {
  color: var(--text);
}

.fitting-item-charge {
  color: var(--muted);
  font-size: var(--t-sm);
}

.fitting-item-mutation {
  color: var(--accent);
  font-size: var(--t-xs);
}

.fitting-item-count {
  margin-left: auto;
  color: var(--muted);
}

.fitting-skills {
  display: flex;
  align-items: center;
  gap: var(--s3);
  flex-wrap: wrap;
}

.fitting-editor-link {
  color: var(--accent);
  font-size: var(--t-sm);
  text-decoration: none;
}

.fitting-skills-label {
  font-size: var(--t-sm);
  color: var(--muted);
}

.fitting-esi-skills {
  display: flex;
  align-items: center;
  gap: var(--s1);
  flex-wrap: wrap;
}

.fitting-skill-editor {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}

.fitting-skill-list {
  max-height: 240px;
  overflow-y: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
}

.fitting-skill-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  padding: var(--s1) var(--s3);
  border-top: 1px solid var(--line-soft);
}

.fitting-skill-row:first-child {
  border-top: 0;
}

.fitting-skill-name {
  font-size: var(--t-sm);
  color: var(--text-soft);
}

.fitting-conditions {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: var(--s3);
}

.fitting-conditions summary {
  cursor: pointer;
  color: var(--text-soft);
  font-size: var(--t-sm);
}

.fitting-conditions-body {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: var(--s3);
  margin-top: var(--s3);
}

.fitting-condition {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}

.fitting-condition-wide {
  grid-column: 1 / -1;
}

.fitting-condition-hint {
  color: var(--muted);
  font-size: var(--t-xs);
}

.fitting-damage-sliders {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--s3);
}

.fitting-damage-sliders label {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}

.fitting-drone-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  padding: var(--s1) 0;
}
</style>
