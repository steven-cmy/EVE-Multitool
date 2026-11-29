<template>
  <section class="fw" :class="`mode-${mode}`">
    <header class="fw-title">
      <span class="fw-logo" aria-hidden="true">◈</span>
      <span class="fw-tab is-active">{{ i18n.t('fitting.title') }}</span>
      <span class="fw-spacer"></span>
      <button type="button" class="fw-btn is-icon" :disabled="!history.canUndo.value" :title="i18n.t('fitting.window.undo')" @click="undoFit">↶</button>
      <button type="button" class="fw-btn is-icon" :disabled="!history.canRedo.value" :title="i18n.t('fitting.window.redo')" @click="redoFit">↷</button>
      <button type="button" class="fw-btn" @click="showHistory = true">{{ i18n.t('fitting.window.history') }}</button>
      <button type="button" class="fw-btn" @click="shareLink">{{ i18n.t('fitting.window.share') }}</button>
      <span v-if="engineStatus === 'loading'" class="fw-engine">
        {{ i18n.t(`fitting.engine.${engineStage}`) }} — {{ engineProgress }}%
      </span>
      <n-button v-if="mode !== 'desktop'" size="tiny" @click="showBrowser = true">
        {{ i18n.t('fitting.window.browse') }}
      </n-button>
    </header>

    <div class="fw-body">
      <!-- 左栏：舰船和装配 / 装备 / 弹药 -->
      <aside v-if="mode === 'desktop'" class="fw-left">
        <ModuleBrowser
          :saved-fits="savedFits"
          :charge-context="chargeContext"
          :requested-tab="requestedTab"
          :slot-filter="slotFilter"
          :resources="browserResources"
          :ship="browserShip"
          @ship="onShip"
          @module="onModule"
          @charge="onCharge"
          @load-saved="loadSaved"
          @clear-slot-filter="slotFilter = undefined"
        />
        <div class="fw-actions">
          <button type="button" class="fw-btn" @click="showImport = true">
            {{ i18n.t('fitting.window.import') }}
          </button>
          <button type="button" class="fw-btn" @click="saveFit">{{ i18n.t('fitting.editor.save') }}</button>
          <button type="button" class="fw-btn" @click="copyEft">{{ i18n.t('fitting.editor.export') }}</button>
          <button type="button" class="fw-btn" :disabled="!activeId" @click="removeSaved">
            {{ i18n.t('fitting.editor.delete') }}
          </button>
        </div>
        <FitDock
          :fit="fit"
          :names="names"
          :bays="{ cargo: bays.cargo, drone: bays.drone, fighter: bays.fighter }"
          :capacities="{
            cargo: bays.cargoCapacity,
            drone: bays.droneCapacity,
            fighter: bays.fighterCapacity,
          }"
          :drone-active="droneActiveCount"
          @action="onDockAction"
        />
      </aside>

      <!-- 中栏：装配名、校验、圆环槽位、资源 -->
      <main class="fw-center">
        <div class="fw-head">
          <input v-model="fitName" class="fw-name" :placeholder="i18n.t('fitting.editor.name')" @input="persist" />
          <n-popover v-if="violations.length > 0" trigger="click" placement="bottom-start">
            <template #trigger>
              <button type="button" class="fw-violations" :aria-label="i18n.t('fitting.editor.violations')">
                <span aria-hidden="true">⚠</span> {{ violations.length }}
              </button>
            </template>
            <div class="fw-violation-list">
              <div v-for="(violation, index) in violations" :key="index">{{ violationText(violation) }}</div>
            </div>
          </n-popover>
          <span v-if="mode !== 'mobile'" class="fw-ship-name">{{ typeName(fit.ship.type_id) }}</span>
          <span class="fw-spacer"></span>
          <span v-if="notice" class="fw-notice" role="status">{{ notice }}</span>
        </div>

        <div v-if="engineStatus === 'error'" class="fw-banner is-error">
          {{ engineError }}
          <n-button text size="small" @click="loadEngine">{{ i18n.t('fitting.retry') }}</n-button>
        </div>
        <div v-else-if="calcError" class="fw-banner is-error">{{ calcError }}</div>

        <SlotRing
          v-if="mode !== 'mobile'"
          :fit="displayFit"
          :counts="counts"
          :names="names"
          :ship-name="typeName(fit.ship.type_id)"
          :empty-labels="emptyLabels"
          :selected="selected"
          :gauges="gauges"
          :hardpoints="hardpoints"
          :modes="shipModes"
          :ammo="ammo"
          @mode="onSelectMode"
          @activate="onSlotActivate"
          @inspect="onSlotInspect"
          @menu="onMenuSlot"
          @drop="onSlotDrop"
          @drop-ring="onLooseDrop"
          @unfit="onUnfitDrop"
        />

        <template v-else>
          <div class="fw-ship-card">
            <img :src="shipRender" alt="" />
            <b>{{ typeName(fit.ship.type_id) }}</b>
          </div>
        </template>

        <!-- CPU / 电网 / 校准：剩余/总量，超出时红色（游戏里是 -44.0/408.0） -->
        <div v-if="stats" class="fw-resources">
          <div class="fw-bays">
            <div class="fw-bay" :title="i18n.t('fitting.window.cargoBay')">
              <span class="fw-bay-icon" aria-hidden="true">▣</span>
              <span class="num">{{ fixedNumber(bays.cargo, 1) }} / {{ fixedNumber(bays.cargoCapacity, 1) }} m³</span>
            </div>
            <div class="fw-bay" :title="i18n.t('fitting.window.droneBay')">
              <span class="fw-bay-icon" aria-hidden="true">✈</span>
              <span class="num">{{ fixedNumber(bays.drone, 1) }} / {{ fixedNumber(bays.droneCapacity, 1) }} m³</span>
            </div>
          </div>
          <div v-for="res in resources" :key="res.key" class="fw-resource" :class="{ 'is-over': res.over }">
            <span class="fw-resource-label">{{ res.label }}</span>
            <span class="fw-resource-value num"><b class="fw-resource-left">{{ res.left }}</b>/{{ res.total }}</span>
          </div>
        </div>

        <SlotList
          v-if="mode === 'mobile'"
          :fit="displayFit"
          :counts="counts"
          :names="names"
          :titles="rackTitles"
          :empty-labels="emptyLabels"
          :state-labels="stateLabels"
          @select="onSelectRow"
        />

        <div v-if="mode !== 'desktop'" class="fw-actions is-row">
          <button type="button" class="fw-btn is-primary" @click="openBrowser('modules')">
            {{ i18n.t('fitting.window.addModule') }}
          </button>
          <button type="button" class="fw-btn" @click="showImport = true">{{ i18n.t('fitting.window.import') }}</button>
          <button type="button" class="fw-btn" @click="saveFit">{{ i18n.t('fitting.editor.save') }}</button>
          <button type="button" class="fw-btn" @click="copyEft">{{ i18n.t('fitting.editor.export') }}</button>
        </div>
        <FitDock
          v-if="mode !== 'desktop'"
          :fit="fit"
          :names="names"
          :bays="{ cargo: bays.cargo, drone: bays.drone, fighter: bays.fighter }"
          :capacities="{
            cargo: bays.cargoCapacity,
            drone: bays.droneCapacity,
            fighter: bays.fighterCapacity,
          }"
          :drone-active="droneActiveCount"
          @action="onDockAction"
        />
        <div v-if="history.entries.value.length > 1" class="fw-history-strip">
          <span class="fw-history-strip-title">{{ i18n.t('fitting.window.history') }}</span>
          <button
            v-for="entry in history.historyList.value.slice(0, 24)"
            :key="entry.index"
            type="button"
            class="fw-history-card"
            :class="{ 'is-current': entry.index === history.index.value }"
            :title="`${new Date(entry.at).toLocaleTimeString()} · ${entry.label}`"
            @click="jumpHistory(entry.index)"
          ></button>
        </div>
      </main>

      <!-- 右栏：属性面板 -->
      <aside class="fw-right">
        <StatsPanel v-if="stats" :stats="stats" @manage-drones="showDrones = true" />
        <div v-else class="fw-banner">
          {{ engineStatus === 'ready' ? i18n.t('fitting.loading') : i18n.t('fitting.window.waitEngine') }}
        </div>
        <FittingSettings :conditions="conditions" />
      </aside>
    </div>

    <!-- 平板 / 手机：装备树放进抽屉 -->
    <n-drawer
      v-if="mode !== 'desktop'"
      v-model:show="showBrowser"
      :placement="mode === 'mobile' ? 'bottom' : 'left'"
      :height="mode === 'mobile' ? '88%' : undefined"
      :width="mode === 'mobile' ? undefined : 340"
    >
      <n-drawer-content :title="i18n.t('fitting.window.browse')" closable :body-content-style="{ padding: '8px' }">
        <ModuleBrowser
          :saved-fits="savedFits"
          :charge-context="chargeContext"
          :requested-tab="requestedTab"
          :slot-filter="slotFilter"
          :resources="browserResources"
          :ship="browserShip"
          @ship="onShip"
          @module="onModule"
          @charge="onCharge"
          @load-saved="loadSaved"
          @clear-slot-filter="slotFilter = undefined"
        />
      </n-drawer-content>
    </n-drawer>

    <n-dropdown
      trigger="manual"
      placement="bottom-start"
      :show="menu.show"
      :x="menu.x"
      :y="menu.y"
      :options="menuOptions"
      @select="onMenuSelect"
      @clickoutside="menu.show = false"
    />

    <!-- 导入：EFT / DNA / ESI JSON / 角色的 ESI 装配 -->
    <n-modal v-model:show="showImport" preset="card" :title="i18n.t('fitting.window.import')" class="fw-modal">
      <div class="fw-import">
        <n-select v-model:value="importFormat" :options="importFormatOptions" size="small" />
        <n-input v-model:value="importText" type="textarea" :rows="9" :placeholder="importPlaceholder" />
        <div class="fw-import-actions">
          <n-button type="primary" size="small" @click="importFit">{{ i18n.t('fitting.editor.import') }}</n-button>
          <span v-if="importError" class="fw-import-error">{{ importError }}</span>
        </div>

        <details class="fw-esi">
          <summary>{{ i18n.t('fitting.editor.esi.title') }}</summary>
          <div class="fw-esi-row">
            <n-input
              v-model:value="esiToken"
              size="small"
              type="password"
              :placeholder="i18n.t('fitting.editor.esi.token')"
            />
            <n-input-number
              v-model:value="esiCharacterID"
              size="small"
              :show-button="false"
              :placeholder="i18n.t('fitting.editor.esi.character')"
            />
            <n-button size="small" :loading="esiLoading" @click="fetchEsiFittings">
              {{ i18n.t('fitting.editor.esi.fetch') }}
            </n-button>
          </div>
          <div v-if="esiError" class="fw-import-error">{{ esiError }}</div>
          <div v-for="fitting in esiFittings" :key="fitting.fitting_id" class="fw-esi-item">
            <span>{{ fitting.name }}</span>
            <n-button size="tiny" @click="importEsiFitting(fitting)">{{ i18n.t('fitting.editor.esi.import') }}</n-button>
          </div>
        </details>
      </div>
    </n-modal>

    <!-- 无人机管理 -->
    <n-modal v-model:show="showDrones" preset="card" :title="i18n.t('fitting.panel.manageDrones')" class="fw-modal">
      <div v-if="drones.length === 0" class="fw-banner">{{ i18n.t('fitting.window.noDrones') }}</div>
      <div v-for="drone in drones" :key="drone.typeID" class="fw-drone">
        <img :src="iconUrl(drone.typeID)" alt="" />
        <span class="fw-drone-name">{{ typeName(drone.typeID) }} × {{ drone.quantity }}</span>
        <n-input-number
          :value="activeOf(drone)"
          :min="0"
          :max="drone.quantity"
          size="tiny"
          @update:value="(value: number | null) => conditions.setDroneActive(drone.typeID, value ?? 0)"
        />
        <n-button size="tiny" @click="removeDroneStack(drone.typeID)">×</n-button>
      </div>
      <p class="fw-hint">{{ i18n.t('fitting.window.droneHint') }}</p>
    </n-modal>

    <!-- 模拟历史：撤销/重做共用的快照栈 -->
    <n-modal v-model:show="showHistory" preset="card" :title="i18n.t('fitting.window.history')" class="fw-modal">
      <div class="fw-history">
        <button
          v-for="entry in history.historyList.value"
          :key="entry.index"
          type="button"
          class="fw-history-row"
          :class="{ 'is-current': entry.index === history.index.value }"
          @click="jumpHistory(entry.index)"
        >
          <span class="fw-history-time">{{ new Date(entry.at).toLocaleTimeString() }}</span>
          <span class="fw-history-label">{{ entry.label }}</span>
          <span class="fw-history-ship">{{ typeName(entry.fit.ship.type_id) }}</span>
        </button>
      </div>
    </n-modal>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Fit as EsfFit, State, Violation } from '@eveshipfit/dogma-engine';
import { getImageUrl } from '@/api/eis';
import { fetchCharacterFittings, type EsiFittingSummary } from '@/api/esi/character';
import {
  getSearchRowMap,
  getType,
  getTypeDogma,
  listTypeIdsByGroup,
  loadFittingIndexRows,
  pickLocale,
  type FittingIndexRow,
  type SdeSearchRow,
  type SdeType,
  type SdeTypeDogma,
} from '@/api/sde';
import ModuleBrowser, { type BrowserTab } from '@/components/Fitting/ModuleBrowser.vue';
import FitDock, { type DockAction } from '@/components/Fitting/FitDock.vue';
import SlotRing from '@/components/Fitting/SlotRing.vue';
import SlotList from '@/components/Fitting/SlotList.vue';
import StatsPanel from '@/components/Fitting/StatsPanel.vue';
import FittingSettings from '@/components/Fitting/FittingSettings.vue';
import { useConditions } from '@/components/Fitting/useConditions';
import { useFitHistory } from '@/components/Fitting/useFitHistory';
import type { SlotDropPayload } from '@/components/Fitting/SlotRing.vue';
import { normalizeDna } from '@/tools/fitting/dna';
import { detectImportFormat, extractEsfLink } from '@/tools/fitting/importDetect';
import { parseEft } from '@/tools/fitting/eft';
import { getEngineClient } from '@/tools/fitting/engine/client';
import type { FitStats } from '@/tools/fitting/engine/esf';
import { fixedNumber } from '@/tools/fitting/gameFormat';
import {
  addCargo,
  addDrone,
  addFighter,
  chargeFits,
  clearBoosterToCargo,
  clearImplantToCargo,
  clearSlot,
  droneStacks,
  firstEmptyIndex,
  fitsEqual,
  itemAt,
  removeCargo,
  removeDrone,
  removeFighter,
  setBooster,
  setCargoQuantity,
  setCharge,
  setDroneQuantity,
  setFighterQuantity,
  setImplant,
  setModule,
  setShip,
  setState,
  swapSlots,
  toEft,
  withDisplayStates,
  type RackKind,
} from '@/tools/fitting/model';
import { blockingViolation } from '@/tools/fitting/placement';
import type { ShipInfo } from '@/tools/fitting/shipFilter';
import { moduleSlotKind } from '@/tools/fitting/slots';
import { useFittingStore } from '@/stores/FittingStore';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useSkillStore } from '@/stores/SkillStore';

const CURRENT_KEY = 'fitting-current';

const DEFAULT_SHIP = 587; // 裂谷级，新手最常见的起点

const i18n = useI18n();
const langStore = useLanguageStore();
const skillStore = useSkillStore();
const fittingStore = useFittingStore();
const conditions = useConditions();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const fit = ref<EsfFit>({ ship: { type_id: DEFAULT_SHIP }, items: [] } as EsfFit);
const history = useFitHistory(fit.value);
const fitName = ref(i18n.t('fitting.window.newFit'));
const activeId = ref<string>();
const stats = ref<FitStats>();
const violations = ref<Violation[]>([]);
const calcError = ref<string>();
const notice = ref<string>();
const shipDogma = ref<SdeTypeDogma>();
const shipCapacity = ref(0);
const selected = ref<{ kind: RackKind; index: number }>();
const selectedDogma = ref<SdeTypeDogma>();
const requestedTab = ref<BrowserTab>();
const slotFilter = ref<RackKind>();
const showHistory = ref(false);
/** 隐形装置（groupID 330）——开隐身会关闭其它装备，隐身期间其它装备不能开启 */
const cloakTypes = ref<Set<number>>(new Set());
const indexByType = ref<Map<number, FittingIndexRow>>(new Map());
const variants = ref<{ typeID: number; name: string; meta: number }[]>([]);

const engineStatus = ref<'loading' | 'ready' | 'error'>('loading');
const engineStage = ref<'engine' | 'data' | 'init'>('engine');
const engineProgress = ref(0);
const engineError = ref<string>();

const showBrowser = ref(false);
const showImport = ref(false);
const showDrones = ref(false);
const importFormat = ref<'auto' | 'eft' | 'dna' | 'esi' | 'esf'>('auto');
const importText = ref('');
const importError = ref<string>();
const esiToken = ref('');
const esiCharacterID = ref<number | null>(null);
const esiFittings = ref<EsiFittingSummary[]>([]);
const esiLoading = ref(false);
const esiError = ref<string>();

const menu = reactive({ show: false, x: 0, y: 0, kind: 'high' as RackKind, index: 0 });

/* ---------- 响应式布局：≥1100 三栏，768–1099 两栏（左栏变抽屉），<768 单栏 ---------- */
const mode = ref<'desktop' | 'tablet' | 'mobile'>('desktop');
let queries: MediaQueryList[] = [];
const updateMode = () => {
  mode.value = window.matchMedia('(min-width: 1100px)').matches
    ? 'desktop'
    : window.matchMedia('(min-width: 768px)').matches
      ? 'tablet'
      : 'mobile';
};

/* ---------- 名称 ---------- */
let searchRows = new Map<number, SdeSearchRow>();
const nameTick = ref(0);

const typeName = (typeID: number): string => {
  void nameTick.value;
  const row = searchRows.get(typeID);
  if (!row) {
    return String(typeID);
  }
  return (lang.value === 'zh' ? row[2] || row[1] : row[1] || row[2]) || String(typeID);
};

const englishName = (typeID: number): string => searchRows.get(typeID)?.[1] || String(typeID);

/** 给圆环用的 typeID → 名称表（随语言和名称加载刷新） */
const names = computed(() => {
  void nameTick.value;
  const map = new Map<number, string>();
  for (const item of fit.value.items) {
    map.set(item.type_id, typeName(item.type_id));
    if (item.charge) {
      map.set(item.charge.type_id, typeName(item.charge.type_id));
    }
  }
  return map;
});

const iconUrl = (typeID: number): string => {
  try {
    return getImageUrl({ id: typeID, category: 'types', variation: 'icon', size: 32 });
  } catch {
    return '';
  }
};

const shipRender = computed(() => {
  try {
    return getImageUrl({ id: fit.value.ship.type_id, category: 'types', variation: 'render', size: 128 });
  } catch {
    return '';
  }
});

/* ---------- 槽位数量 ---------- */
const attrOf = (dogma: SdeTypeDogma | undefined, id: number): number =>
  dogma?.dogmaAttributes.find((entry) => entry.attributeID === id)?.value ?? 0;

const counts = computed<Record<RackKind, number>>(() => {
  const slots = stats.value?.slots;
  const dogma = shipDogma.value;
  return {
    high: Math.min(8, slots?.high ?? attrOf(dogma, 14)),
    medium: Math.min(8, slots?.mid ?? attrOf(dogma, 13)),
    low: Math.min(8, slots?.low ?? attrOf(dogma, 12)),
    rig: Math.min(3, slots?.rig ?? attrOf(dogma, 1137)),
    // 游戏里 T3 巡洋舰只有 4 个子系统位（核心 / 防御 / 攻击 / 推进）；SDE 的 maxSubSystems 还是旧值 5
    subsystem: Math.min(4, attrOf(dogma, 1367)),
  };
});

const rackTitles = computed<Record<RackKind, string>>(() => ({
  high: i18n.t('fitting.slots.high'),
  medium: i18n.t('fitting.slots.mid'),
  low: i18n.t('fitting.slots.low'),
  rig: i18n.t('fitting.slots.rig'),
  subsystem: i18n.t('fitting.slots.subsystem'),
}));

const emptyLabels = computed<Record<RackKind, string>>(() => ({
  high: i18n.t('fitting.window.emptyHigh'),
  medium: i18n.t('fitting.window.emptyMid'),
  low: i18n.t('fitting.window.emptyLow'),
  rig: i18n.t('fitting.window.emptyRig'),
  subsystem: i18n.t('fitting.window.emptySub'),
}));

const stateLabels = computed<Record<State, string>>(() => ({
  offline: i18n.t('fitting.editor.state.offline'),
  online: i18n.t('fitting.editor.state.online'),
  active: i18n.t('fitting.editor.state.active'),
  overload: i18n.t('fitting.editor.state.overload'),
}));

/* ---------- 资源 ---------- */
const resources = computed(() => {
  const s = stats.value;
  if (!s) {
    return [];
  }
  const row = (key: string, label: string, used: number, total: number, digits = 1) => ({
    key,
    label,
    over: used > total,
    left: fixedNumber(total - used, digits),
    total: fixedNumber(total, digits),
  });
  return [
    row('cpu', 'CPU', s.cpuUsed, s.cpuOutput),
    row('power', i18n.t('fitting.window.powerGrid'), s.powerUsed, s.powerOutput),
    row('calibration', i18n.t('fitting.stats.calibration'), s.calibrationUsed, s.calibration, 0),
  ];
});

/** 浏览器资源过滤用：当前已用 / 总量 */
const browserResources = computed(() => {
  const s = stats.value;
  if (!s) {
    return undefined;
  }
  return {
    cpu: { used: s.cpuUsed, total: s.cpuOutput },
    power: { used: s.powerUsed, total: s.powerOutput },
    calibration: { used: s.calibrationUsed, total: s.calibration },
  };
});

/** 浏览器船体过滤：当前舰船类型/船组/改装件尺寸 */
const browserShip = computed<ShipInfo | undefined>(() => {
  const row = indexByType.value.get(fit.value.ship.type_id);
  if (!row) {
    return undefined;
  }
  const rigSize = shipDogma.value?.dogmaAttributes.find((entry) => entry.attributeID === 1547)?.value;
  return { typeID: fit.value.ship.type_id, groupID: row[2], rigSize };
});

/* ---------- 圆环外的资源弧、硬点点阵、货舱容量 ---------- */
/**
 * 资源弧：已用 ÷ 舰船总量。总量用引擎算出的当前舰船属性（含技能）；
 * 引擎还没算完时先用舰船 SDE 属性（cpuOutput 48 / powerOutput 11 / upgradeCapacity 1132）。
 */
const gauges = computed(() => {
  const s = stats.value;
  if (s) {
    return {
      cpu: { used: s.cpuUsed, total: s.cpuOutput },
      power: { used: s.powerUsed, total: s.powerOutput },
      calibration: { used: s.calibrationUsed, total: s.calibration },
    };
  }
  const dogma = shipDogma.value;
  return dogma
    ? {
        cpu: { used: 0, total: attrOf(dogma, 48) },
        power: { used: 0, total: attrOf(dogma, 11) },
        calibration: { used: 0, total: attrOf(dogma, 1132) },
      }
    : undefined;
});

/** 已占用的炮台 / 发射器硬点：看高槽装备带的 turretFitted(42) / launcherFitted(40) 效果 */
const hardpointsUsed = ref({ turret: 0, launcher: 0 });

watch(
  () => fit.value.items,
  async (items) => {
    let turret = 0;
    let launcher = 0;
    for (const item of items) {
      if (item.slot.type !== 'high') {
        continue;
      }
      const dogma = await getTypeDogma(item.type_id);
      const effects = (dogma?.dogmaEffects ?? []).map((effect) => effect.effectID);
      if (effects.includes(42)) {
        turret++;
      } else if (effects.includes(40)) {
        launcher++;
      }
    }
    hardpointsUsed.value = { turret, launcher };
  },
  { immediate: true },
);

const hardpoints = computed(() => ({
  turret: { used: hardpointsUsed.value.turret, total: stats.value?.slots.turret ?? 0 },
  launcher: { used: hardpointsUsed.value.launcher, total: stats.value?.slots.launcher ?? 0 },
}));

/** 能开启的装备（有默认效果）和能过载的装备（有 heatDamage(1211) 属性） */
const caps = ref<{ activatable: Set<number>; heatable: Set<number> }>();

watch(
  () => fit.value.items,
  async (items) => {
    const activatable = new Set<number>();
    const heatable = new Set<number>();
    for (const item of items) {
      if (item.slot.type !== 'high' && item.slot.type !== 'medium' && item.slot.type !== 'low') {
        continue;
      }
      const dogma = await getTypeDogma(item.type_id);
      const isActive = dogma?.dogmaEffects.some((effect) => effect.isDefault) ?? false;
      if (isActive) {
        activatable.add(item.type_id);
      }
      // 能开启的装备和带 heatDamage(1211) 的装备都可以过热
      if (isActive || dogma?.dogmaAttributes.some((entry) => entry.attributeID === 1211)) {
        heatable.add(item.type_id);
      }
    }
    caps.value = { activatable, heatable };
  },
  { immediate: true },
);

/** 圆环和槽位列表显示用的装配：被动装备不会显示成“开启” */
const displayFit = computed(() => withDisplayStates(fit.value, caps.value));

/** 无人机舱 / 货舱 / 舰载机仓已用体积（物品体积 × 数量，体积来自 SDE） */
const bayUsed = ref({ drone: 0, cargo: 0, fighter: 0 });

watch(
  () => fit.value.items,
  async (items) => {
    let drone = 0;
    let cargo = 0;
    let fighter = 0;
    for (const item of items) {
      if (
        item.slot.type !== 'drone_bay' &&
        item.slot.type !== 'cargo' &&
        item.slot.type !== 'fighter_bay'
      ) {
        continue;
      }
      const type = await getType(item.type_id);
      const volume = (type?.volume ?? 0) * (item.quantity ?? 1);
      if (item.slot.type === 'drone_bay') {
        drone += volume;
      } else if (item.slot.type === 'fighter_bay') {
        fighter += volume;
      } else {
        cargo += volume;
      }
    }
    bayUsed.value = { drone, cargo, fighter };
  },
  { immediate: true },
);

const bays = computed(() => ({
  drone: bayUsed.value.drone,
  cargo: bayUsed.value.cargo,
  fighter: bayUsed.value.fighter,
  droneCapacity: stats.value?.drones.bayCapacity ?? attrOf(shipDogma.value, 283),
  cargoCapacity: shipCapacity.value,
  fighterCapacity: attrOf(shipDogma.value, 2055),
}));

/* ---------- 无人机 ---------- */
const drones = computed(() => droneStacks(fit.value));
const DEFAULT_ACTIVE_DRONES = 5;
const activeOf = (drone: { typeID: number; quantity: number }): number =>
  conditions.activeDrones.value[drone.typeID] ?? Math.min(drone.quantity, DEFAULT_ACTIVE_DRONES);

const droneActiveCount = (typeID: number): number => {
  const drone = drones.value.find((entry) => entry.typeID === typeID);
  return drone ? activeOf(drone) : 0;
};

const removeDroneStack = (typeID: number) => {
  updateFit((current) => removeDrone(current, typeID));
};

/** 第一个空脑插/增效剂槽；满了返回 -1 */
const freeImplantIndex = (): number => {
  for (let index = 1; index <= 10; index++) {
    if (
      !fit.value.items.some(
        (item) => item.slot.type === 'implant' && 'index' in item.slot && item.slot.index === index,
      )
    ) {
      return index;
    }
  }
  return -1;
};

const freeBoosterIndex = (): number => {
  for (let index = 1; index <= 3; index++) {
    if (
      !fit.value.items.some(
        (item) => item.slot.type === 'booster' && 'index' in item.slot && item.slot.index === index,
      )
    ) {
      return index;
    }
  }
  return -1;
};

const onDockAction = (action: DockAction) => {
  switch (action.type) {
    case 'addCargo':
      updateFit((current) => addCargo(current, action.typeID), 'cargo');
      break;
    case 'setCargo':
      updateFit(
        (current) => setCargoQuantity(current, action.typeID, action.quantity),
        'cargo quantity',
      );
      break;
    case 'removeCargo':
      updateFit((current) => removeCargo(current, action.typeID), 'cargo');
      break;
    case 'addDrone':
      updateFit((current) => addDrone(current, action.typeID), 'drone');
      break;
    case 'setDrone':
      updateFit(
        (current) => setDroneQuantity(current, action.typeID, action.quantity),
        'drone quantity',
      );
      break;
    case 'setDroneActive':
      conditions.setDroneActive(action.typeID, action.quantity);
      break;
    case 'removeDrone':
      removeDroneStack(action.typeID);
      break;
    case 'addImplant': {
      const index = freeImplantIndex();
      if (index < 0) {
        flash(i18n.t('fitting.window.dock.fullImplants'));
        return;
      }
      updateFit((current) => setImplant(current, index, action.typeID), 'implant');
      break;
    }
    case 'removeImplant':
      updateFit((current) => clearImplantToCargo(current, action.index), 'implant to cargo');
      break;
    case 'addBooster': {
      const index = freeBoosterIndex();
      if (index < 0) {
        flash(i18n.t('fitting.window.dock.fullBoosters'));
        return;
      }
      updateFit((current) => setBooster(current, index, action.typeID), 'booster');
      break;
    }
    case 'removeBooster':
      updateFit((current) => clearBoosterToCargo(current, action.index), 'booster to cargo');
      break;
    case 'addFighter':
      updateFit((current) => addFighter(current, action.typeID), 'fighter');
      break;
    case 'setFighter':
      updateFit(
        (current) => setFighterQuantity(current, action.typeID, action.quantity),
        'fighter quantity',
      );
      break;
    case 'removeFighter':
      updateFit((current) => removeFighter(current, action.typeID), 'fighter');
      break;
  }
};

/* ---------- 计算 ---------- */
let calcToken = 0;

const recalculate = async () => {
  if (engineStatus.value !== 'ready') {
    return;
  }
  const token = ++calcToken;
  try {
    const activeDrones = drones.value
      .map((drone) => ({ typeID: drone.typeID, count: Math.min(drone.quantity, activeOf(drone)) }))
      .filter((drone) => drone.count > 0);

    let boosterEffects: { typeID: number; effects: number[] }[] = [];
    if (conditions.sideEffectIDs.value.length > 0) {
      const booster = fit.value.items.find((item) => item.slot.type === 'booster');
      if (booster) {
        boosterEffects = [{ typeID: booster.type_id, effects: conditions.sideEffectIDs.value }];
      }
    }

    const result = await getEngineClient().calculate({
      // Vue 的 reactive 代理不能 structured-clone，发送前转成纯数据
      fit: JSON.parse(JSON.stringify(fit.value)) as EsfFit,
      skills: { ...skillStore.skills },
      environment: {
        damage_profile: conditions.damageProfile.value,
        reactive_armor: conditions.reactiveAdapt.value ? 'damage_profile' : 'do_not_adapt',
        security: conditions.security.value,
      },
      drones: activeDrones,
      boosterEffects,
      validate: true,
    });
    if (token !== calcToken) {
      return;
    }
    stats.value = result.stats;
    violations.value = (result.violations ?? []) as Violation[];
    calcError.value = undefined;
  } catch (err) {
    if (token === calcToken) {
      calcError.value = err instanceof Error ? err.message : String(err);
    }
  }
};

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
    void recalculate();
  } catch (err) {
    engineStatus.value = 'error';
    engineError.value = err instanceof Error ? err.message : String(err);
  }
};

/* ---------- 持久化当前装配 ---------- */
const persist = () => {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(CURRENT_KEY, JSON.stringify({ fit: fit.value, name: fitName.value }));
  } catch {
    // 忽略存储错误
  }
};

const restoreCurrent = () => {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    const raw = localStorage.getItem(CURRENT_KEY);
    if (!raw) {
      return;
    }
    const parsed = JSON.parse(raw) as { fit?: EsfFit; name?: string };
    if (parsed.fit?.ship?.type_id && Array.isArray(parsed.fit.items)) {
      fit.value = parsed.fit;
      fitName.value = parsed.name || fitName.value;
      history.reset(fit.value, 'restore');
    }
  } catch {
    // 忽略损坏的本地存储
  }
};

const flash = (text: string) => {
  notice.value = text;
  window.setTimeout(() => {
    if (notice.value === text) {
      notice.value = undefined;
    }
  }, 2500);
};

/** 所有对装配的修改都走这里：没有实际变化就不记历史、不重算 */
const updateFit = (
  mutate: (current: EsfFit) => EsfFit,
  label = 'edit',
  options: { recordHistory?: boolean } = {},
) => {
  const next = mutate(fit.value);
  if (fitsEqual(next, fit.value)) {
    return;
  }
  fit.value = next;
  if (options.recordHistory !== false) {
    history.record(fit.value, label);
  }
  fittingStore.markDirty();
  persist();
  void recalculate();
};

const applyHistoryFit = (next: EsfFit | undefined) => {
  if (!next) {
    return;
  }
  fit.value = next;
  fittingStore.markDirty();
  persist();
  void recalculate();
};

const undoFit = () => applyHistoryFit(history.undo());
const redoFit = () => applyHistoryFit(history.redo());
const jumpHistory = (index: number) => {
  applyHistoryFit(history.jump(index));
  showHistory.value = false;
};

const onKeydown = (event: KeyboardEvent) => {
  if (!(event.ctrlKey || event.metaKey)) {
    return;
  }
  const key = event.key.toLowerCase();
  if (key === 'z') {
    event.preventDefault();
    if (event.shiftKey) {
      redoFit();
    } else {
      undoFit();
    }
  } else if (key === 'y') {
    event.preventDefault();
    redoFit();
  }
};

/* ---------- 浏览器 / 槽位交互 ---------- */
const openBrowser = (tab: BrowserTab) => {
  requestedTab.value = undefined;
  requestedTab.value = tab;
  if (mode.value !== 'desktop') {
    showBrowser.value = true;
  }
};

const onShip = async (typeID: number) => {
  updateFit((current) => setShip(current, typeID));
  selected.value = undefined;
  if (mode.value !== 'desktop') {
    showBrowser.value = false;
  }
};

const slotKindOf = async (typeID: number): Promise<RackKind | undefined> => {
  const dogma = await getTypeDogma(typeID);
  const kind = moduleSlotKind((dogma?.dogmaEffects ?? []).map((effect) => effect.effectID));
  if (kind === 'high' || kind === 'low' || kind === 'rig' || kind === 'subsystem') {
    return kind;
  }
  return kind === 'mid' ? 'medium' : undefined;
};

/** 放置前用引擎校验船体/槽位/改装件限制；resource/skill 只警告不阻断 */
const validateCandidate = async (candidate: EsfFit): Promise<Violation | undefined> => {
  try {
    const result = await getEngineClient().calculate({
      fit: JSON.parse(JSON.stringify(candidate)) as EsfFit,
      skills: { ...skillStore.skills },
      validate: true,
    });
    return blockingViolation((result.violations ?? []) as Violation[]);
  } catch {
    return undefined;
  }
};

const placeModule = async (
  kind: RackKind,
  index: number,
  typeID: number,
  label = 'place module',
): Promise<boolean> => {
  const dogma = await getTypeDogma(typeID);
  const state: State = dogma?.dogmaEffects.some((effect) => effect.isDefault)
    ? 'active'
    : 'online';
  const candidate = setModule(fit.value, kind, index, typeID, state);
  const blocked = await validateCandidate(candidate);
  if (blocked) {
    flash(violationText(blocked));
    return false;
  }
  updateFit(() => candidate, label);
  selected.value = { kind, index };
  return true;
};

const onModule = async (typeID: number, categoryID: number) => {
  if (categoryID === 18) {
    updateFit((current) => addDrone(current, typeID));
    flash(i18n.t('fitting.window.droneAdded', { name: typeName(typeID) }));
    return;
  }
  const kind = await slotKindOf(typeID);
  if (!kind) {
    flash(i18n.t('fitting.window.cannotFit'));
    return;
  }
  const total = counts.value[kind];
  // 选中了同类型的槽位就装在那里，否则装进第一个空槽
  const index =
    selected.value?.kind === kind && selected.value.index < total
      ? selected.value.index
      : firstEmptyIndex(fit.value, kind, total);
  if (index < 0) {
    flash(i18n.t('fitting.window.noFreeSlot', { slot: rackTitles.value[kind] }));
    return;
  }
  const placed = await placeModule(kind, index, typeID, 'fit module');
  if (placed && mode.value === 'mobile') {
    showBrowser.value = false;
  }
};

const chargeAttributes = (dogma: SdeTypeDogma | undefined) => {
  const attributes = new Map<number, number>(
    (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
  );
  return {
    groups: [604, 605, 606, 607, 608]
      .map((id) => attributes.get(id))
      .filter((value): value is number => value !== undefined),
    size: attributes.get(128),
  };
};

/** 当前选中的装备能装的弹药（用来过滤弹药标签） */
const chargeContext = computed(() => {
  const slot = selected.value;
  const item = slot ? itemAt(fit.value, slot.kind, slot.index) : undefined;
  if (!item || !selectedDogma.value) {
    return undefined;
  }
  const { groups, size } = chargeAttributes(selectedDogma.value);
  return groups.length > 0 ? { groups, size, moduleName: typeName(item.type_id) } : undefined;
});

watch(
  () => (selected.value ? itemAt(fit.value, selected.value.kind, selected.value.index)?.type_id : undefined),
  async (typeID) => {
    selectedDogma.value = typeID ? await getTypeDogma(typeID) : undefined;
  },
  { immediate: true },
);

const onCharge = (typeID: number) => {
  const slot = selected.value;
  if (!slot || !itemAt(fit.value, slot.kind, slot.index)) {
    flash(i18n.t('fitting.window.pickModuleFirst'));
    return;
  }
  updateFit((current) => setCharge(current, slot.kind, slot.index, typeID));
  if (mode.value === 'mobile') {
    showBrowser.value = false;
  }
};

const sameSlot = (item: { slot: { type: string; index?: number } }, kind: RackKind, index: number) =>
  item.slot.type === kind && item.slot.index === index;


/** 应用槽位状态；隐身逻辑：开隐身会关掉其它装备，隐身期间其它装备不能开启 */
const applySlotState = (kind: RackKind, index: number, next: State) => {
  const item = itemAt(fit.value, kind, index);
  if (!item) {
    return;
  }
  const isCloak = cloakTypes.value.has(item.type_id);
  const activating = next === 'active' || next === 'overload';
  const otherCloakActive = fit.value.items.some(
    (entry) =>
      !sameSlot(entry, kind, index) &&
      (entry.state === 'active' || entry.state === 'overload') &&
      cloakTypes.value.has(entry.type_id),
  );

  if (!isCloak && activating && otherCloakActive) {
    flash(i18n.t('fitting.window.cloakActive'));
    return;
  }

  if (isCloak && activating) {
    // 开隐身：其它正在运行的装备全部转为 online（关闭但不离线）
    updateFit(
      (current) => ({
        ...current,
        items: current.items.map((entry) => {
          if (sameSlot(entry, kind, index)) {
            return { ...entry, state: next };
          }
          return entry.state === 'active' || entry.state === 'overload'
            ? { ...entry, state: 'online' }
            : entry;
        }),
      }),
      'cloak',
      { recordHistory: false },
    );
    return;
  }

  updateFit((current) => setState(current, kind, index, next), 'state', {
    recordHistory: false,
  });
};

let slotTimer: number | undefined;

const cancelSlotTimer = () => {
  if (slotTimer !== undefined) {
    window.clearTimeout(slotTimer);
    slotTimer = undefined;
  }
};

const cycleSlotState = (kind: RackKind, index: number) => {
  const item = itemAt(fit.value, kind, index);
  if (!item) {
    return;
  }
  let next: State;
  if (item.state === 'offline') {
    next = 'online';
  } else if (item.state === 'overload') {
    next = 'active';
  } else if (item.state === 'active') {
    next = 'online';
  } else {
    next = caps.value && caps.value.activatable.has(item.type_id) ? 'active' : 'offline';
  }
  applySlotState(kind, index, next);
};

/** 单击：延迟 220ms 执行开关，避免和双击选中冲突 */
const onSlotActivate = (kind: RackKind, index: number, event: MouseEvent) => {
  const item = itemAt(fit.value, kind, index);
  if (!item) {
    return;
  }
  if (event.shiftKey) {
    cancelSlotTimer();
    applySlotState(kind, index, item.state === 'overload' ? 'active' : 'overload');
    return;
  }
  cancelSlotTimer();
  slotTimer = window.setTimeout(() => {
    slotTimer = undefined;
    cycleSlotState(kind, index);
  }, 220);
};

/** 双击：选中槽位并只显示这个槽位能装的装备 */
const onSlotInspect = (kind: RackKind, index: number) => {
  cancelSlotTimer();
  selected.value = { kind, index };
  slotFilter.value = kind;
  openBrowser('modules');
  if (mode.value !== 'desktop') {
    showBrowser.value = true;
  }
};

/** 拖放：浏览器 → 槽位；槽位 → 同类型槽位（移动/替换） */
const onSlotDrop = async (kind: RackKind, index: number, payload: SlotDropPayload) => {
  if (payload.kind === 'type') {
    if (payload.categoryID === 18) {
      updateFit((current) => addDrone(current, payload.typeID), 'add drone');
      return;
    }
    if (payload.slotKind && payload.slotKind !== kind) {
      return;
    }
    const actual = await slotKindOf(payload.typeID);
    if (actual !== kind) {
      flash(i18n.t('fitting.window.cannotFit'));
      return;
    }
    await placeModule(kind, index, payload.typeID, 'drop module');
    return;
  }

  const fromKind = payload.fromKind;
  const fromIndex = payload.fromIndex;
  if (fromKind === undefined || fromIndex === undefined || fromKind !== kind) {
    return;
  }
  // 同类型槽位：目标有装备就交换，目标为空就移动（状态和弹药一起走）
  updateFit((current) => swapSlots(current, fromKind, fromIndex, kind, index), 'swap module');
  selected.value = { kind, index };
};

/** 拖到圆环空白 / 拖离槽位：浏览器装备自动进第一个可用槽，已装装备卸下 */
const onLooseDrop = async (payload: SlotDropPayload) => {
  if (payload.kind === 'slot') {
    onUnfitDrop(payload);
    return;
  }
  if (payload.categoryID === 18) {
    updateFit((current) => addDrone(current, payload.typeID), 'add drone');
    return;
  }
  const kind = payload.slotKind ?? (await slotKindOf(payload.typeID));
  if (!kind) {
    flash(i18n.t('fitting.window.cannotFit'));
    return;
  }
  const total = counts.value[kind];
  const index = firstEmptyIndex(fit.value, kind, total);
  if (index < 0) {
    flash(i18n.t('fitting.window.noFreeSlot', { slot: rackTitles.value[kind] }));
    return;
  }
  await placeModule(kind, index, payload.typeID, 'drop module');
};

const onUnfitDrop = (payload: SlotDropPayload) => {
  if (payload.fromKind === undefined || payload.fromIndex === undefined) {
    return;
  }
  updateFit(
    (current) => clearSlot(current, payload.fromKind!, payload.fromIndex!),
    'unfit module',
  );
  selected.value = undefined;
};

const openMenu = (kind: RackKind, index: number, x: number, y: number) => {
  if (!itemAt(fit.value, kind, index)) {
    return;
  }
  menu.kind = kind;
  menu.index = index;
  menu.x = x;
  menu.y = y;
  menu.show = true;
};

const onMenuSlot = async (kind: RackKind, index: number, event: MouseEvent) => {
  selected.value = { kind, index };
  const item = itemAt(fit.value, kind, index);
  if (!item) {
    return;
  }
  variants.value = [];
  menu.kind = kind;
  menu.index = index;
  menu.x = event.clientX;
  menu.y = event.clientY;
  menu.show = false;

  const row = indexByType.value.get(item.type_id);
  if (row) {
    const ids = await listTypeIdsByGroup(row[2], false).catch(() => [] as number[]);
    const currentSlot = row[5];
    const candidates = ids
      .filter((id) => id !== item.type_id)
      .map((id) => indexByType.value.get(id))
      .filter((entry): entry is FittingIndexRow => Boolean(entry) && entry![1] === 7)
      .filter((entry) => currentSlot === undefined || entry[5] === currentSlot)
      .slice(0, 40);

    const named = await Promise.all(
      candidates.map(async (entry) => {
        const type = await getType(entry[0]).catch(() => undefined);
        return {
          typeID: entry[0],
          name: type ? pickLocale(type.name, lang.value) : String(entry[0]),
          meta: entry[3] ?? 0,
        };
      }),
    );
    named.sort((a, b) => a.meta - b.meta || a.name.localeCompare(b.name, lang.value));
    variants.value = named;
  }
  menu.show = true;
};

const onSelectRow = (kind: RackKind, index: number, event: MouseEvent) => {
  selected.value = { kind, index };
  slotFilter.value = kind;
  if (!itemAt(fit.value, kind, index)) {
    openBrowser('modules');
    return;
  }
  openMenu(kind, index, event.clientX, event.clientY);
};

const menuOptions = computed(() => {
  const item = itemAt(displayFit.value, menu.kind, menu.index);
  const options: {
    label: string;
    key: string;
    disabled?: boolean;
    children?: { label: string; key: string }[];
  }[] = (['online', 'active', 'overload', 'offline'] as State[]).map((state) => ({
    label: `${stateLabels.value[state]}${item?.state === state ? ' ✓' : ''}`,
    key: `state:${state}`,
  }));
  options.push({
    label: i18n.t('fitting.window.removeCharge'),
    key: 'charge:remove',
    disabled: !item?.charge,
  });
  if (variants.value.length > 0) {
    options.push({
      label: i18n.t('fitting.window.variants'),
      key: 'variants',
      children: variants.value.map((variant) => ({
        label: variant.name,
        key: `variant:${variant.typeID}`,
      })),
    });
  }
  options.push({ label: i18n.t('fitting.window.unfit'), key: 'unfit' });
  if (mode.value === 'mobile') {
    options.push({ label: i18n.t('fitting.window.chooseCharge'), key: 'charge:pick' });
  }
  return options;
});

const onMenuSelect = async (key: string) => {
  menu.show = false;
  const { kind, index } = menu;
  if (key.startsWith('state:')) {
    updateFit((current) => setState(current, kind, index, key.slice(6) as State), 'state', {
      recordHistory: false,
    });
  } else if (key === 'charge:remove') {
    updateFit((current) => setCharge(current, kind, index, undefined));
  } else if (key === 'charge:pick') {
    openBrowser('charges');
  } else if (key === 'unfit') {
    updateFit((current) => clearSlot(current, kind, index));
  } else if (key.startsWith('variant:')) {
    const current = itemAt(fit.value, kind, index);
    if (!current) {
      return;
    }
    const variantID = Number(key.slice('variant:'.length));
    const variantDogma = await getTypeDogma(variantID);
    const attributes = new Map(
      (variantDogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
    );
    let candidate = setModule(fit.value, kind, index, variantID, current.state);

    if (current.charge?.type_id) {
      const chargeType = await getType(current.charge.type_id).catch(() => undefined);
      const chargeDogma = await getTypeDogma(current.charge.type_id).catch(() => undefined);
      const size = chargeDogma?.dogmaAttributes.find((entry) => entry.attributeID === 128)?.value;
      if (
        chargeType &&
        chargeFits({ attributes }, { groupID: chargeType.groupID, size })
      ) {
        candidate = setCharge(candidate, kind, index, current.charge.type_id);
      }
    }

    const blocked = await validateCandidate(candidate);
    if (blocked) {
      flash(violationText(blocked));
      return;
    }
    updateFit(() => candidate, 'variant');
  }
};

/* ---------- 校验提示 ---------- */
const violationText = (violation: Violation): string => {
  const rule = violation.rule;
  const key = `fitting.editor.rules.${rule.type}`;
  return i18n.te(key) ? i18n.t(key) : rule.type;
};

/* ---------- 保存 / 载入 / 导出 / 导入 ---------- */
const savedFits = computed(() => fittingStore.sorted.map((entry) => ({ id: entry.id, name: entry.name })));

const saveFit = () => {
  const record = fittingStore.save(fitName.value, fit.value);
  activeId.value = record.id;
  flash(i18n.t('fitting.window.saved'));
};

const loadSaved = (id: string) => {
  const loaded = fittingStore.load(id);
  if (!loaded) {
    return;
  }
  fit.value = loaded;
  history.reset(loaded, 'saved');
  activeId.value = id;
  fitName.value = fittingStore.saved.find((entry) => entry.id === id)?.name ?? fitName.value;
  selected.value = undefined;
  persist();
  void recalculate();
  if (mode.value !== 'desktop') {
    showBrowser.value = false;
  }
};

const removeSaved = () => {
  if (activeId.value) {
    fittingStore.remove(activeId.value);
    activeId.value = undefined;
  }
};

const copyEft = async () => {
  try {
    await navigator.clipboard.writeText(toEft(fit.value, fitName.value, englishName));
    flash(i18n.t('fitting.editor.exported'));
  } catch (err) {
    flash(err instanceof Error ? err.message : String(err));
  }
};

/** 分享链接：esf/1 链接，和 eveship.fit 的 ?fit= 参数兼容 */
const shareLink = async () => {
  try {
    const link = await getEngineClient().exportLink(fit.value);
    const url = new URL(window.location.href);
    url.searchParams.set('fit', link.startsWith('esf1:') ? link : `esf1:${link}`);
    await navigator.clipboard.writeText(url.toString());
    flash(i18n.t('fitting.window.shareCopied'));
  } catch (err) {
    flash(err instanceof Error ? err.message : String(err));
  }
};

const importFromQuery = async () => {
  const raw = new URLSearchParams(window.location.search).get('fit');
  if (!raw) {
    return;
  }
  const link = extractEsfLink(raw) ?? raw.replace(/^esf1:/i, '');
  try {
    const imported = await getEngineClient().importEft('esf', link, { ...skillStore.skills });
    applyImported(imported);
    flash(i18n.t('fitting.window.imported', { format: 'ESF' }));
  } catch (err) {
    flash(err instanceof Error ? err.message : String(err));
  }
};

const importFormatOptions = computed(() => [
  { value: 'auto', label: i18n.t('fitting.editor.importFormat.auto') },
  { value: 'eft', label: i18n.t('fitting.editor.importFormat.eft') },
  { value: 'dna', label: i18n.t('fitting.editor.importFormat.dna') },
  { value: 'esi', label: i18n.t('fitting.editor.importFormat.esi') },
  { value: 'esf', label: i18n.t('fitting.editor.importFormat.esf') },
]);

const importPlaceholder = computed(() =>
  importFormat.value === 'esi'
    ? '{"name":"…","ship_type_id":587,"items":[…]}'
    : importFormat.value === 'dna'
      ? '[Rifter, DNA] — paste DNA or a fitting:… link'
      : i18n.t('fitting.window.importHint'),
);

const applyImported = (imported: EsfFit, name?: string) => {
  fit.value = imported;
  history.reset(imported, 'import');
  if (name) {
    fitName.value = name;
  }
  activeId.value = undefined;
  selected.value = undefined;
  slotFilter.value = undefined;
  persist();
  void recalculate();
};

const importFit = async () => {
  importError.value = undefined;
  try {
    const text = importText.value;
    const format = (importFormat.value === 'auto'
      ? detectImportFormat(text)
      : importFormat.value) as 'eft' | 'dna' | 'esi' | 'esf';

    let payload: string | object = text;
    if (format === 'esf') {
      const link = extractEsfLink(text);
      if (!link) {
        throw new Error(i18n.t('fitting.window.importBadLink'));
      }
      payload = link;
    } else if (format === 'dna') {
      payload = normalizeDna(text);
    } else if (format === 'esi') {
      payload = JSON.parse(text) as object;
    }

    const parsed = format === 'eft' ? parseEft(text) : undefined;
    const imported = await getEngineClient().importEft(
      format,
      payload as string,
      { ...skillStore.skills },
    );
    const importedName =
      parsed?.fitName ??
      (typeof imported === 'object' && 'name' in imported && typeof imported.name === 'string'
        ? imported.name
        : undefined);
    applyImported(imported, importedName);
    showImport.value = false;
    importText.value = '';
    flash(i18n.t('fitting.window.imported', { format: format.toUpperCase() }));
  } catch (err) {
    importError.value = err instanceof Error ? err.message : String(err);
  }
};

const fetchEsiFittings = async () => {
  if (!esiToken.value.trim() || !esiCharacterID.value) {
    esiError.value = i18n.t('fitting.editor.esi.needInput');
    return;
  }
  esiLoading.value = true;
  esiError.value = undefined;
  try {
    esiFittings.value = await fetchCharacterFittings(esiCharacterID.value, esiToken.value);
  } catch (err) {
    esiError.value = err instanceof Error ? err.message : String(err);
  } finally {
    esiLoading.value = false;
  }
};

const importEsiFitting = async (fitting: EsiFittingSummary) => {
  try {
    const imported = await getEngineClient().importEft('esi', fitting, { ...skillStore.skills });
    applyImported(imported, fitting.name);
    showImport.value = false;
  } catch (err) {
    esiError.value = err instanceof Error ? err.message : String(err);
  }
};

/* ---------- 联动 ---------- */
watch(
  () => fit.value.ship.type_id,
  async (typeID) => {
    shipDogma.value = await getTypeDogma(typeID);
    const shipType = await getType(typeID);
    shipCapacity.value = shipType?.capacity ?? 0;
    void loadShipModes(typeID, shipType);
  },
  { immediate: true },
);

/* ---------- 弹药装载比例：装进去的弹药体积 / 装备容量 ---------- */
interface AmmoInfo {
  capacity: number;
  takesCharges: boolean;
}
const moduleAmmo = reactive(new Map<number, AmmoInfo>());
const chargeVolume = reactive(new Map<number, number>());

watch(
  () => fit.value.items.map((item) => `${item.type_id}:${item.charge?.type_id ?? ''}`).join(','),
  async () => {
    for (const item of fit.value.items) {
      if (!moduleAmmo.has(item.type_id) && ['high', 'medium', 'low'].includes(item.slot.type)) {
        const [type, dogma] = await Promise.all([getType(item.type_id), getTypeDogma(item.type_id)]);
        moduleAmmo.set(item.type_id, {
          capacity: type?.capacity ?? 0,
          // chargeGroup1：能装弹药的装备才有
          takesCharges: attrOf(dogma, 604) > 0,
        });
      }
      const chargeID = item.charge?.type_id;
      if (chargeID !== undefined && !chargeVolume.has(chargeID)) {
        chargeVolume.set(chargeID, (await getType(chargeID))?.volume ?? 0);
      }
    }
  },
  { immediate: true },
);

/** 每个槽位的弹药：比例 0..1 与发数；不能装弹药的装备没有 */
const ammo = computed(() => {
  const map = new Map<string, { ratio: number; count: number }>();
  for (const item of fit.value.items) {
    const info = moduleAmmo.get(item.type_id);
    if (!info?.takesCharges || !('index' in item.slot)) {
      continue;
    }
    const key = `${item.slot.type}-${item.slot.index}`;
    const volume = item.charge ? (chargeVolume.get(item.charge.type_id) ?? 0) : 0;
    if (!item.charge || volume <= 0 || info.capacity <= 0) {
      map.set(key, { ratio: 0, count: 0 });
      continue;
    }
    const count = Math.floor(info.capacity / volume + 1e-9);
    map.set(key, { ratio: Math.min(1, (count * volume) / info.capacity), count });
  }
  return map;
});

/* ---------- T3 驱逐舰模式：Ship Modifiers 分组里以舰船英文名开头的类型 ---------- */
const SHIP_MODE_GROUP = 1306;
const shipModeTypes = ref<SdeType[]>([]);

const loadShipModes = async (typeID: number, shipType: SdeType | undefined) => {
  shipModeTypes.value = [];
  const shipName = shipType?.name.en;
  if (!shipName) {
    return;
  }
  try {
    const ids = await listTypeIdsByGroup(SHIP_MODE_GROUP, true);
    const types = await Promise.all(ids.map((id) => getType(id)));
    if (fit.value.ship.type_id !== typeID) {
      return;
    }
    shipModeTypes.value = types
      .filter((type): type is SdeType => Boolean(type?.name.en?.startsWith(`${shipName} `)))
      .sort((a, b) => a.typeID - b.typeID);
  } catch {
    // 没有 SDE 索引时不显示模式
  }
};

const shipModes = computed(() =>
  shipModeTypes.value.map((type) => ({
    typeID: type.typeID,
    name: pickLocale(type.name, lang.value),
  })),
);

const onSelectMode = (typeID: number) => {
  updateFit((current) => ({ ...current, ship: { ...current.ship, mode: typeID } }));
};

watch(
  () => [
    conditions.damageProfile.value,
    conditions.reactiveAdapt.value,
    conditions.security.value,
    conditions.sideEffectText.value,
    conditions.activeDrones.value,
  ],
  () => {
    conditions.save();
    void recalculate();
  },
  { deep: true },
);

watch(
  () => skillStore.skills,
  () => void recalculate(),
  { deep: true },
);

watch(lang, () => {
  nameTick.value++;
});

onMounted(async () => {
  updateMode();
  queries = ['(min-width: 1100px)', '(min-width: 768px)'].map((query) => window.matchMedia(query));
  queries.forEach((query) => query.addEventListener('change', updateMode));

  restoreCurrent();
  window.addEventListener('keydown', onKeydown);
  void loadFittingIndexRows()
    .then((rows) => {
      indexByType.value = new Map(rows.map((row) => [row[0], row]));
      cloakTypes.value = new Set(rows.filter((row) => row[2] === 330).map((row) => row[0]));
    })
    .catch(() => undefined);
  void skillStore.ensureSkillIDs().catch(() => undefined);
  void getSearchRowMap().then((rows) => {
    searchRows = rows;
    nameTick.value++;
  });
  await loadEngine();
  await importFromQuery();
});

onBeforeUnmount(() => {
  queries.forEach((query) => query.removeEventListener('change', updateMode));
  window.removeEventListener('keydown', onKeydown);
});
</script>

<style scoped>
/* 游戏装配窗口：深色底，琥珀色高亮，三栏。颜色沿用 theme.css 的变量。 */
.fw {
  --fw-amber: #d7a34a;
  border: 1px solid var(--line-strong);
  background: var(--panel);
  color: var(--text);
}

.fw-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s5);
  row-gap: 6px;
  padding: 8px var(--s6);
  border-bottom: 1px solid var(--line);
  background: var(--panel-inset);
}

.fw-logo {
  color: var(--text-soft);
  font-size: 1.3rem;
}

.fw-tab {
  padding: 2px 0;
  font-size: var(--t-lg);
}

.fw-tab.is-active {
  border-bottom: 2px solid var(--fw-amber);
  color: var(--text);
}

.fw-spacer {
  flex: 1;
}

.fw-engine {
  color: var(--muted);
  font-size: var(--t-sm);
}

.fw-body {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr) 340px;
  gap: var(--s6);
  padding: var(--s6);
  height: clamp(640px, calc(100vh - 170px), 900px);
}

.mode-tablet .fw-body {
  grid-template-columns: minmax(0, 1fr) 320px;
}

.mode-mobile .fw-body {
  display: flex;
  flex-direction: column;
  height: auto;
  padding: var(--s4);
}

.fw-left,
.fw-right,
.fw-center {
  min-width: 0;
  min-height: 0;
}

.fw-left {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.fw-left :deep(.browser) {
  flex: 1 1 auto;
  min-height: 0;
}

.fw-left :deep(.dock) {
  flex: 0 0 auto;
  max-height: 46%;
}

.fw-right {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  overflow-y: auto;
  scrollbar-width: thin;
}

.fw-center {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  overflow-y: auto;
  scrollbar-width: thin;
}

.fw-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
}

.fw-actions.is-row {
  grid-template-columns: repeat(auto-fit, minmax(80px, 1fr));
}

.fw-btn {
  min-height: 32px;
  padding: 4px var(--s5);
  border: 1px solid var(--line-strong);
  background: var(--button-bg);
  color: var(--text);
  font: inherit;
  font-size: var(--t-md);
  cursor: pointer;
}

.fw-btn:hover:not(:disabled) {
  border-color: var(--fw-amber);
  background: var(--button-bg-hover);
}

.fw-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.fw-btn.is-primary {
  border-color: var(--fw-amber);
  color: #f2e9c9;
}

.fw-btn.is-icon {
  min-height: 28px;
  padding: 2px 8px;
  line-height: 1;
}

.fw-history {
  display: flex;
  flex-direction: column;
  max-height: 420px;
  overflow-y: auto;
}

.fw-history-row {
  display: flex;
  align-items: baseline;
  gap: var(--s4);
  padding: 5px 8px;
  border: 0;
  border-bottom: 1px solid var(--line-soft);
  background: transparent;
  color: var(--text-soft);
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  cursor: pointer;
}

.fw-history-row:hover {
  background: var(--accent-soft);
}

.fw-history-row.is-current {
  color: var(--text);
  border-left: 2px solid var(--fw-amber);
}

.fw-history-time {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.fw-history-label {
  flex: 1;
}

.fw-history-ship {
  color: var(--muted);
}

.fw-history-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px var(--s6);
  border-top: 1px solid var(--line);
  overflow-x: auto;
}

.fw-history-strip-title {
  color: var(--muted);
  font-size: var(--t-sm);
  white-space: nowrap;
}

.fw-history-card {
  width: 12px;
  height: 12px;
  padding: 0;
  border: 1px solid var(--line-strong);
  background: var(--panel-inset);
  cursor: pointer;
}

.fw-history-card:hover {
  border-color: var(--fw-amber);
}

.fw-history-card.is-current {
  border-color: var(--fw-amber);
  background: var(--fw-amber);
}

.fw-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s4);
}

.fw-name {
  width: min(260px, 100%);
  padding: 4px 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--t-lg);
}

.fw-name:hover,
.fw-name:focus {
  border-color: var(--line);
  outline: none;
  background: var(--panel-inset);
}

.fw-ship-name {
  color: var(--muted);
  font-size: var(--t-md);
}

.fw-violations {
  padding: 2px 8px;
  border: 1px solid #b53a34;
  background: rgba(181, 58, 52, 0.15);
  color: #ff6a5e;
  font: inherit;
  cursor: pointer;
}

.fw-violation-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: 320px;
  font-size: var(--t-sm);
}

.fw-notice {
  color: var(--fw-amber);
  font-size: var(--t-sm);
}

.fw-banner {
  padding: var(--s4);
  border: 1px solid var(--line);
  color: var(--muted);
  font-size: var(--t-sm);
}

.fw-banner.is-error {
  border-color: #b53a34;
  color: #ff8a80;
}

.fw-bays {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-right: auto;
  color: var(--text-soft);
  font-size: var(--t-md);
}

.fw-bay {
  display: flex;
  align-items: center;
  gap: var(--s3);
}

.fw-bay-icon {
  width: 18px;
  color: var(--muted);
  text-align: center;
}

.fw-resources {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: flex-end;
  gap: var(--s6);
  padding: var(--s3) var(--s4);
  margin-top: auto;
}

.fw-resource {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  min-width: 100px;
}

.fw-resource-label {
  color: var(--text);
  font-weight: 600;
  font-size: var(--t-md);
}

.fw-resource-value {
  color: var(--text-soft);
  font-size: var(--t-md);
}

.fw-resource-left {
  color: var(--text);
  font-weight: 400;
}

.fw-resource.is-over .fw-resource-left {
  color: var(--fw-over, #ff3b2f);
}

.fw-resource-value {
  color: var(--fw-resource, #8b949a);
}

.fw-ship-card {
  display: flex;
  align-items: center;
  gap: var(--s5);
}

.fw-ship-card img {
  width: 64px;
  height: 64px;
  border: 1px solid var(--line);
}

.fw-import {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.fw-import-actions {
  display: flex;
  align-items: center;
  gap: var(--s4);
}

.fw-import-error {
  color: #ff8a80;
  font-size: var(--t-sm);
}

.fw-esi summary {
  cursor: pointer;
  color: var(--text-soft);
  font-size: var(--t-sm);
}

.fw-esi-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
  margin: var(--s3) 0;
}

.fw-esi-item,
.fw-drone {
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s2) 0;
  border-top: 1px solid var(--line-soft);
}

.fw-drone img {
  width: 28px;
  height: 28px;
}

.fw-drone-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fw-hint {
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>

<style>
.fw-modal {
  width: min(560px, 94vw);
}
</style>
