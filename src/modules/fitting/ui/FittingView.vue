<template>
  <section class="fw" :class="`mode-${mode}`">
    <header class="fw-title">
      <span class="fw-logo" aria-hidden="true">◈</span>
      <span class="fw-tab is-active">{{ i18n.t('fitting.title') }}</span>
      <span class="fw-spacer"></span>
      <button
        type="button"
        class="fw-btn is-icon"
        :disabled="!history.canUndo.value"
        :title="i18n.t('fitting.window.undo')"
        @click="undoFit"
      >
        ↶
      </button>
      <button
        type="button"
        class="fw-btn is-icon"
        :disabled="!history.canRedo.value"
        :title="i18n.t('fitting.window.redo')"
        @click="redoFit"
      >
        ↷
      </button>
      <button type="button" class="fw-btn" @click="showHistory = true">
        {{ i18n.t('fitting.window.history') }}
      </button>
      <button type="button" class="fw-btn" @click="shareLink">
        {{ i18n.t('fitting.window.share') }}
      </button>
      <span v-if="engineStatus === 'loading'" class="fw-engine">
        {{ i18n.t(`fitting.engine.${engineStage}`) }} — {{ engineProgress }}%
      </span>
      <n-button v-if="mode !== 'desktop'" size="tiny" @click="showBrowser = true">
        {{ i18n.t('fitting.window.browse') }}
      </n-button>
    </header>

    <div v-if="tabs.length > 0" class="fw-tabs">
      <div
        v-for="tab in tabs"
        :key="tab.id"
        class="fw-tab-item"
        :class="{ 'is-active': tab.id === activeTabId }"
        @click="activateTab(tab.id)"
      >
        <span class="fw-tab-name">{{ tab.name || i18n.t('fitting.window.newFit') }}</span>
        <button
          type="button"
          class="fw-tab-close"
          :aria-label="i18n.t('fitting.window.closeTab')"
          @click.stop="closeTab(tab.id)"
        >
          ×
        </button>
      </div>
      <button
        type="button"
        class="fw-tab-add"
        :title="i18n.t('fitting.window.newTab')"
        @click="newTab()"
      >
        +
      </button>
    </div>

    <div v-if="activeTab" class="fw-body">
      <!-- 左栏：舰船和装配 / 装备 / 弹药 -->
      <aside v-if="mode === 'desktop'" class="fw-left">
        <ModuleBrowser
          :saved-fits="savedFits"
          :charge-context="chargeContext"
          :charge-modules="chargeModules"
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
          <button type="button" class="fw-btn" @click="saveFit">
            {{ i18n.t('fitting.editor.save') }}
          </button>
          <button type="button" class="fw-btn" @click="openExport">
            {{ i18n.t('fitting.editor.export') }}
          </button>
          <button type="button" class="fw-btn" :disabled="!activeId" @click="removeSaved">
            {{ i18n.t('fitting.editor.delete') }}
          </button>
        </div>
      </aside>

      <!-- 中栏：装配名、校验、圆环槽位、资源 -->
      <main class="fw-center">
        <div class="fw-head">
          <input
            v-model="fitName"
            class="fw-name"
            :placeholder="i18n.t('fitting.editor.name')"
            @input="persist"
          />
          <div class="fw-head-conditions">
            <label class="fw-head-condition" :title="i18n.t('fitting.conditions.reactiveHint')">
              <span>{{ i18n.t('fitting.conditions.reactive') }}</span>
              <n-switch v-model:value="reactiveAdapt" size="small" />
            </label>
          </div>
          <n-popover v-if="violations.length > 0" trigger="click" placement="bottom-start">
            <template #trigger>
              <button
                type="button"
                class="fw-violations"
                :aria-label="i18n.t('fitting.editor.violations')"
              >
                <span aria-hidden="true">⚠</span> {{ violations.length }}
              </button>
            </template>
            <div class="fw-violation-list">
              <div v-for="group in groupedViolations" :key="group.key" class="fw-violation-group">
                <div class="fw-violation-title">
                  <span>{{ group.label }}</span>
                  <b v-if="group.count > 1" class="num">×{{ group.count }}</b>
                </div>
                <details v-if="group.details.length > 0">
                  <summary>{{ i18n.t('fitting.editor.detail') }}</summary>
                  <div v-for="(detail, index) in group.details" :key="index">{{ detail }}</div>
                </details>
              </div>
            </div>
          </n-popover>
          <n-popover
            v-if="hasShip && mode !== 'mobile'"
            trigger="hover"
            :delay="260"
            placement="bottom-start"
            @update:show="(show: boolean) => show && loadShipInfo(fit.ship.type_id)"
          >
            <template #trigger>
              <TypeLabel
                class="fw-ship-name"
                :type-id="fit.ship.type_id"
                :name="typeName(fit.ship.type_id)"
                :icon="false"
                new-tab
              />
            </template>
            <div class="fw-ship-info">
              <b>{{ typeName(fit.ship.type_id) }}</b>
              <p v-if="shipInfo.loading">{{ i18n.t('fitting.loading') }}</p>
              <EveHtml v-else-if="shipInfo.description" :text="shipInfo.description" />
              <template v-if="shipInfo.bonuses.length > 0">
                <h4>{{ i18n.t('fitting.window.shipBonuses') }}</h4>
                <div v-for="(bonus, index) in shipInfo.bonuses" :key="index" class="fw-ship-bonus">
                  <span v-if="bonus.title" class="fw-ship-bonus-title">{{ bonus.title }}</span>
                  <span v-if="bonus.value" class="fw-ship-bonus-value num">{{ bonus.value }}</span>
                  <EveHtml v-if="bonus.text" :text="bonus.text" class="fw-ship-bonus-text" />
                </div>
              </template>
            </div>
          </n-popover>
          <span class="fw-spacer"></span>
          <span v-if="notice" class="fw-notice" role="status">{{ notice }}</span>
          <button
            v-if="hasShip && mode !== 'mobile'"
            type="button"
            class="fw-view-toggle"
            @click="toggleViewMode"
          >
            {{
              viewMode === 'ring'
                ? i18n.t('fitting.window.listView')
                : i18n.t('fitting.window.ringView')
            }}
          </button>
        </div>

        <div v-if="engineStatus === 'error'" class="fw-banner is-error">
          {{ engineError }}
          <n-button text size="small" @click="loadEngine">{{ i18n.t('fitting.retry') }}</n-button>
        </div>
        <div v-else-if="calcError" class="fw-banner is-error">{{ calcError }}</div>

        <SlotRing
          v-if="mode !== 'mobile' && hasShip && viewMode === 'ring'"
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
          :invalid="invalidSlots"
          :invalid-label="i18n.t('fitting.window.invalidAbyssal')"
          @mode="onSelectMode"
          @activate="onSlotActivate"
          @inspect="onSlotInspect"
          @menu="onMenuSlot"
          @drop="onSlotDrop"
          @drop-ring="onLooseDrop"
          @unfit="onUnfitDrop"
          @clear-selection="clearSelection"
        />
        <FitListView
          v-else-if="mode !== 'mobile' && hasShip"
          :fit="displayFit"
          :counts="counts"
          :names="names"
          :titles="rackTitles"
          :empty-labels="emptyLabels"
          :state-labels="stateLabels"
          :selected="selected"
          @activate="onSlotActivate"
          @inspect="onSlotInspect"
          @menu="onMenuSlot"
          @drop="onListDrop"
        />

        <template v-else-if="mode === 'mobile'">
          <div v-if="hasShip" class="fw-ship-card">
            <img :src="shipRender" alt="" />
            <b
              ><TypeLabel
                :type-id="fit.ship.type_id"
                :name="typeName(fit.ship.type_id)"
                :icon="false"
                new-tab
            /></b>
          </div>
        </template>

        <div v-if="!hasShip" class="fw-empty-ship">
          <b>{{ i18n.t('fitting.window.emptyShipTitle') }}</b>
          <span>{{ i18n.t('fitting.window.emptyShipHint') }}</span>
        </div>

        <!-- CPU / 电网 / 校准：剩余/总量，超出时红色（游戏里是 -44.0/408.0） -->
        <div v-if="stats" class="fw-resources">
          <div class="fw-bays">
            <div v-for="chip in bayChips" :key="chip.key" class="fw-bay-wrap">
              <button type="button" class="fw-bay" @click="toggleBay(chip.key)">
                <span class="fw-bay-icon" aria-hidden="true">{{ chip.icon }}</span>
                <span class="num">{{ chip.value }}</span>
              </button>

              <div v-if="bayPopup === chip.key" class="fw-bay-popover">
                <header class="fw-bay-popover-head">
                  <b>{{ chip.label }}</b>
                  <button type="button" class="fw-bay-popover-close" @click="closeBay">×</button>
                </header>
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
                  :fighter-active="fighterActiveCount"
                  :drone-max-active="droneMaxActive"
                  :fighter-max-active="fighterMaxActive"
                  :booster-side-effects="boosterSideEffects"
                  :only="chip.key"
                  @action="onDockAction"
                />
              </div>
            </div>
          </div>
          <div
            v-for="res in resources"
            :key="res.key"
            class="fw-resource"
            :class="{ 'is-over': res.over }"
          >
            <span class="fw-resource-label">{{ res.label }}</span>
            <span class="fw-resource-value num"
              ><b class="fw-resource-left">{{ res.left }}</b
              >/{{ res.total }}</span
            >
          </div>

          <n-popover
            trigger="hover"
            placement="top-end"
            @update:show="(show: boolean) => show && loadPrice()"
          >
            <template #trigger>
              <button type="button" class="fw-price">
                ≈ <template v-if="priceLoading">…</template
                ><PriceText v-else inline compact :value="priceTotal" />
              </button>
            </template>
            <div class="fw-price-pop">
              <div class="fw-price-head">
                <b>{{ i18n.t('fitting.window.appraisal') }}</b>
                <PriceText inline :value="priceTotal" />
              </div>
              <PriceBasisPicker v-model="priceBasis" />
              <div class="fw-price-note">{{ i18n.t('market.priceMethod.note') }}</div>
              <div v-if="priceLoading" class="fw-price-loading">
                {{ i18n.t('fitting.loading') }}
              </div>
              <div v-for="row in priceRows" :key="row.typeID" class="fw-price-row">
                <TypeLabel
                  class="fw-price-name"
                  :type-id="row.typeID"
                  :name="typeName(row.typeID)"
                  :icon="false"
                  new-tab
                />
                <span class="num">×{{ row.quantity }}</span>
                <PriceText :value="row.total" />
              </div>
              <n-button size="tiny" :disabled="priceRows.length === 0" @click="copyMultibuy">
                {{ i18n.t('fitting.window.copyMultibuy') }}
              </n-button>
              <n-button v-if="canAppraise" size="tiny" :disabled="priceRows.length === 0" @click="openPriceAppraisal">
                {{ i18n.t('fitting.window.openAppraisal') }}
              </n-button>
            </div>
          </n-popover>
        </div>

        <SlotList
          v-if="mode === 'mobile' && hasShip"
          :fit="displayFit"
          :counts="counts"
          :names="names"
          :titles="rackTitles"
          :empty-labels="emptyLabels"
          :state-labels="stateLabels"
          :invalid="invalidSlots"
          :invalid-label="i18n.t('fitting.window.invalidAbyssal')"
          @select="onSelectRow"
        />

        <div v-if="mode !== 'desktop'" class="fw-actions is-row">
          <button type="button" class="fw-btn is-primary" @click="openBrowser('modules')">
            {{ i18n.t('fitting.window.addModule') }}
          </button>
          <button type="button" class="fw-btn" @click="showImport = true">
            {{ i18n.t('fitting.window.import') }}
          </button>
          <button type="button" class="fw-btn" @click="saveFit">
            {{ i18n.t('fitting.editor.save') }}
          </button>
          <button type="button" class="fw-btn" @click="openExport">
            {{ i18n.t('fitting.editor.export') }}
          </button>
        </div>
        <div v-if="activeTab" class="fw-history-strip">
          <span class="fw-history-strip-title">{{ i18n.t('fitting.window.history') }}</span>
          <button
            v-for="entry in history.historyList.value.slice(0, 24)"
            :key="entry.index"
            type="button"
            class="fw-history-card"
            :class="{
              'is-current': entry.index === history.index.value,
              'is-snapshot': entry.snapshot,
            }"
            :title="`${new Date(entry.at).toLocaleTimeString()} · ${historyLabel(entry)}`"
            @click="jumpHistory(entry.index)"
          ></button>
          <button type="button" class="fw-history-snapshot" @click="openSnapshot">
            {{ i18n.t('fitting.window.snapshot') }}
          </button>
        </div>
      </main>

      <!-- 右栏：属性面板 -->
      <aside class="fw-right">
        <StatsPanel v-if="stats" :stats="stats" :conditions="conditions" />
        <div v-else class="fw-banner">
          {{
            engineStatus === 'ready'
              ? i18n.t('fitting.loading')
              : i18n.t('fitting.window.waitEngine')
          }}
        </div>
        <FittingSettings />
      </aside>
    </div>

    <div v-else class="fw-empty-tabs">
      <b>{{ i18n.t('fitting.window.noTabs') }}</b>
      <span>{{ i18n.t('fitting.window.noTabsHint') }}</span>
      <button type="button" class="fw-btn is-primary" @click="newTab()">
        {{ i18n.t('fitting.window.newTab') }}
      </button>
    </div>

    <!-- 平板 / 手机：装备树放进抽屉 -->
    <n-drawer
      v-if="mode !== 'desktop'"
      v-model:show="showBrowser"
      :placement="mode === 'mobile' ? 'bottom' : 'left'"
      :height="mode === 'mobile' ? '88%' : undefined"
      :width="mode === 'mobile' ? undefined : 340"
    >
      <n-drawer-content
        :title="i18n.t('fitting.window.browse')"
        closable
        :body-content-style="{ padding: '8px' }"
      >
        <ModuleBrowser
          :saved-fits="savedFits"
          :charge-context="chargeContext"
          :charge-modules="chargeModules"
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
    <n-modal
      v-model:show="showExport"
      preset="card"
      :title="i18n.t('fitting.editor.export')"
      class="fw-modal"
    >
      <div class="fw-import">
        <n-select v-model:value="exportFormat" :options="exportFormats" size="small" />
        <n-input
          :value="exportText"
          type="textarea"
          :rows="10"
          readonly
          :placeholder="exportBusy ? i18n.t('fitting.loading') : ''"
        />
        <div class="fw-import-actions">
          <n-button size="small" :disabled="!exportText" @click="copyExport">
            {{ i18n.t('fitting.window.copy') }}
          </n-button>
          <n-button size="small" :disabled="!exportText" @click="downloadExport">
            {{ i18n.t('fitting.window.download') }}
          </n-button>
        </div>
      </div>
    </n-modal>

    <!-- 导入：EFT / DNA / ESI JSON / 角色的 ESI 装配 -->
    <n-modal
      v-model:show="showImport"
      preset="card"
      :title="i18n.t('fitting.window.import')"
      class="fw-modal"
    >
      <div class="fw-import">
        <n-select v-model:value="importFormat" :options="importFormatOptions" size="small" />
        <n-input
          v-model:value="importText"
          type="textarea"
          :rows="9"
          :placeholder="importPlaceholder"
        />
        <div class="fw-import-actions">
          <n-button type="primary" size="small" @click="importFit">{{
            i18n.t('fitting.editor.import')
          }}</n-button>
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
            <n-button size="tiny" @click="importEsiFitting(fitting)">{{
              i18n.t('fitting.editor.esi.import')
            }}</n-button>
          </div>
        </details>
      </div>
    </n-modal>

    <!-- 模拟历史：撤销/重做共用的快照栈 -->
    <n-modal
      v-model:show="showHistory"
      preset="card"
      :title="i18n.t('fitting.window.history')"
      class="fw-modal"
    >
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
          <span class="fw-history-label">{{ historyLabel(entry) }}</span>
          <span class="fw-history-ship">{{ typeName(entry.fit.ship.type_id) }}</span>
        </button>
      </div>
    </n-modal>

    <n-modal
      v-model:show="showSnapshot"
      preset="card"
      :title="i18n.t('fitting.window.snapshot')"
      class="fw-modal"
    >
      <div class="fw-import">
        <n-input
          v-model:value="snapshotName"
          :placeholder="i18n.t('fitting.window.snapshotName')"
        />
        <n-button type="primary" size="small" @click="saveSnapshot">
          {{ i18n.t('fitting.window.snapshot') }}
        </n-button>
      </div>
    </n-modal>
  </section>
</template>

<script setup lang="ts">
import {
  computed,
  h,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch,
  type VNodeChild,
} from 'vue';
import { useI18n } from 'vue-i18n';
import type { Fit as EsfFit, State, Violation } from '@eveshipfit/dogma-engine';
import type { FitViolation } from '@/modules/fitting/domain/engine/compute';
import { getImageUrl } from '@/core/images';
import { fetchCharacterFittings, type EsiFittingSummary } from '@/core/esi/character';
import {
  getSearchRowMap,
  getType,
  findTypeByExactName,
  getTypeBonus,
  getTypeDogma,
  listTypeIdsByGroup,
  loadFittingIndexRows,
  loadAbyssalBases,
  getMarketGroupMap,
  type SdeMarketGroup,
  pickLocale,
  type FittingIndexRow,
  type SdeSearchRow,
  type SdeType,
  type SdeTypeDogma,
} from '@/core/sde';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import ModuleBrowser, { type BrowserTab } from '@/modules/fitting/ui/ModuleBrowser.vue';
import FitDock, { type DockAction } from '@/modules/fitting/ui/FitDock.vue';
import FitListView from '@/modules/fitting/ui/FitListView.vue';
import EveHtml from '@/shared/ui/EveHtml.vue';
import SlotRing from '@/modules/fitting/ui/SlotRing.vue';
import SlotList from '@/modules/fitting/ui/SlotList.vue';
import StatsPanel from '@/modules/fitting/ui/StatsPanel.vue';
import FittingSettings from '@/modules/fitting/ui/FittingSettings.vue';
import { useConditions, FITTING_SECURITY } from '@/modules/fitting/ui/useConditions';
import { useFitHistory, type FitHistoryEntry } from '@/modules/fitting/ui/useFitHistory';
import type { SlotDropPayload } from '@/modules/fitting/ui/SlotRing.vue';
import { normalizeDna } from '@/modules/fitting/domain/dna';
import { detectImportFormat, extractEsfLink, normalizeEft } from '@/modules/fitting/domain/importDetect';
import { buildDna, buildFittingXml, parseFittingXml, xmlSlots } from '@/modules/fitting/domain/formats';
import { parseEft } from '@/modules/fitting/domain/eft';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import { fixedNumber } from '@/modules/fitting/domain/gameFormat';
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
  fighterStacks,
  itemAt,
  normalizeBays,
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
  stripTemplateAbyssal,
  swapSlots,
  templateAbyssalSlots,
  toEft,
  withDisplayStates,
  ABYSSAL_META_GROUP,
  type RackKind,
} from '@/modules/fitting/domain/model';
import { blockingViolation } from '@/modules/fitting/domain/placement';
import { menuLists } from '@/modules/fitting/domain/menuLists';
import { isTextEditingTarget } from '@/modules/fitting/domain/keyboard';
import { allocateDrones, allocateFighters, type LaunchLimits } from '@/modules/fitting/domain/launch';
import { MAX_TABS, newFitTarget } from '@/modules/fitting/domain/tabs';
import type { ShipInfo } from '@/modules/fitting/domain/shipFilter';
import { moduleSlotKind } from '@/modules/fitting/domain/slots';
import { useFittingStore } from '@/modules/fitting/store/FittingStore';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useSkillStore } from '@/modules/character';
import { useMarketStore } from '@/shared/market/MarketStore';
import { useRoute, useRouter } from 'vue-router';
import {
  getMarketStatsBatch,
  getReferencePrices,
  type MarketStats,
  type ReferencePrice,
} from '@/core/capabilities/prices';
import PriceText from '@/shared/price/PriceText.vue';
import PriceBasisPicker from '@/shared/market/PriceBasisPicker.vue';
import { usePriceBasis } from '@/shared/market/usePriceBasis';
import { basisPrice, makeBasis } from '@/shared/market/priceBasis';
import { readPriceMethod } from '@/shared/market/priceMethod';
import { formatAttributeValue } from '@/core/sde/format';
import { getDogmaUnits } from '@/core/sde/queries';
import { emit, hasListeners } from '@/core/events/bus';

const CURRENT_KEY = 'fitting-current';
const TABS_KEY = 'fitting-tabs-v1';

const EMPTY_SHIP = 0; // 未选择舰船：不默认裂谷级

const i18n = useI18n();
const langStore = useLanguageStore();
const skillStore = useSkillStore();
const fittingStore = useFittingStore();
const marketStore = useMarketStore();
const router = useRouter();
const route = useRoute();
const conditions = useConditions();
const reactiveAdapt = conditions.reactiveAdapt;
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const fit = ref<EsfFit>({ ship: { type_id: EMPTY_SHIP }, items: [] } as EsfFit);
const history = useFitHistory(fit.value);

interface FitTab {
  id: string;
  name: string;
  fit: EsfFit;
  history: { entries: FitHistoryEntry[]; index: number };
  savedId?: string;
  activeDrones: Record<number, number>;
  activeFighters: Record<number, number>;
  boosterSideEffectIDs: Record<number, number[]>;
}

const tabs = ref<FitTab[]>([]);
const activeTabId = ref<string>();
const activeTab = computed(() => tabs.value.find((tab) => tab.id === activeTabId.value));
const hasShip = computed(() => fit.value.ship.type_id > 0);
const fitName = ref(i18n.t('fitting.window.newFit'));
const activeId = ref<string>();
const stats = ref<FitStats>();
const violations = ref<FitViolation[]>([]);
/** 引擎给出的放出限制；和 stats 一样只对算出它的那艘船有效 */
const launchLimits = ref<LaunchLimits>();
const calcError = ref<string>();
const notice = ref<string>();
const shipDogma = ref<SdeTypeDogma>();
const shipCapacity = ref(0);
const selected = ref<{ kind: RackKind; index: number }[]>([]);
const primarySelected = computed(() => selected.value[selected.value.length - 1]);
const selectedDogma = ref<SdeTypeDogma>();
const requestedTab = ref<BrowserTab>();
const slotFilter = ref<RackKind>();
const showHistory = ref(false);
const showSnapshot = ref(false);
const snapshotName = ref('');
/** 隐形装置（groupID 330）——开隐身会关闭其它装备，隐身期间其它装备不能开启 */
const cloakTypes = ref<Set<number>>(new Set());
const indexByType = ref<Map<number, FittingIndexRow>>(new Map());
/** 深渊装备（元组 15）的 typeID；没有随机属性值的不参与计算，槽位上标记为无效 */
const abyssalTypes = computed(
  () =>
    new Set(
      [...indexByType.value.values()]
        .filter((row) => row[3] === ABYSSAL_META_GROUP)
        .map((row) => row[0]),
    ),
);
const invalidSlots = computed(() => templateAbyssalSlots(fit.value, abyssalTypes.value));
const variants = ref<{ typeID: number; name: string; meta: number }[]>([]);
const similar = ref<{ typeID: number; name: string; meta: number; group: string }[]>([]);

const engineStatus = ref<'loading' | 'ready' | 'error'>('loading');
const engineStage = ref<'engine' | 'data' | 'init'>('engine');
const engineProgress = ref(0);
const engineError = ref<string>();

const showBrowser = ref(false);
type BayKey = 'cargo' | 'drones' | 'fighters' | 'implants' | 'boosters';
const bayPopup = ref<BayKey>();
let baySnapshot: EsfFit | undefined;
const viewMode = ref<'ring' | 'list'>('ring');
const showImport = ref(false);
const showExport = ref(false);
const importFormat = ref<'auto' | 'eft' | 'dna' | 'xml' | 'esi' | 'esf'>('auto');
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
  return (
    row[5]?.[lang.value] ||
    (lang.value === 'zh' ? row[2] || row[1] : row[1] || row[2]) ||
    String(typeID)
  );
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

const shipInfo = reactive({
  loading: false,
  description: '',
  bonuses: [] as { title?: string; text: string; value?: string }[],
});
const shipInfoCache = new Map<
  number,
  { description: string; bonuses: { title?: string; text: string; value?: string }[] }
>();

const loadShipInfo = async (typeID: number) => {
  if (typeID <= 0 || shipInfo.loading) {
    return;
  }
  const cached = shipInfoCache.get(typeID);
  if (cached) {
    Object.assign(shipInfo, cached, { loading: false });
    return;
  }
  shipInfo.loading = true;
  try {
    const [type, bonus, units] = await Promise.all([
      getType(typeID).catch(() => undefined),
      getTypeBonus(typeID).catch(() => undefined),
      getDogmaUnits().catch(() => new Map()),
    ]);
    const bonuses: { title?: string; text: string; value?: string }[] = [];
    const pushBonus = (text: string | undefined, title?: string, value?: string) => {
      if (text || value) {
        bonuses.push({ title, text: text ?? '', value });
      }
    };
    const bonusRow = (
      entry: { bonus?: number; bonusText?: unknown; unitID?: number },
      title?: string,
    ) => {
      const text = pickLocale(entry.bonusText as never, lang.value);
      const unitName = entry.unitID
        ? pickLocale(units.get(entry.unitID)?.displayName, lang.value)
        : undefined;
      const value =
        typeof entry.bonus === 'number' && Number.isFinite(entry.bonus)
          ? formatAttributeValue(entry.bonus, entry.unitID, lang.value, unitName).text
          : undefined;
      pushBonus(text, title, value);
    };
    for (const entry of bonus?.roleBonuses ?? []) {
      bonusRow(entry, i18n.t('fitting.window.roleBonus'));
    }
    for (const group of bonus?.types ?? []) {
      const groupType = await getType(group.typeID).catch(() => undefined);
      const title = groupType ? pickLocale(groupType.name, lang.value) : String(group.typeID);
      for (const entry of group.bonuses ?? []) {
        bonusRow(entry, title);
      }
    }
    for (const entry of bonus?.miscBonuses ?? []) {
      bonusRow(entry);
    }
    const info = {
      description: type ? pickLocale(type.description, lang.value) : '',
      bonuses,
    };
    shipInfoCache.set(typeID, info);
    Object.assign(shipInfo, info, { loading: false });
  } catch {
    shipInfo.loading = false;
  }
};

const shipRender = computed(() => {
  try {
    return getImageUrl({
      id: fit.value.ship.type_id,
      category: 'types',
      variation: 'render',
      size: 128,
    });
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

/** 估价口径；首次使用时沿用原来的取价方式（卖单） */
const priceBasis = usePriceBasis('fitting-price-basis', makeBasis('sell', readPriceMethod()));

/** 最近一次取到的原始价格；切换取价方式时只重算，不再请求 */
const priceData = shallowRef<{
  items: { typeID: number; quantity: number }[];
  stats: Map<number, MarketStats>;
  references: Map<number, ReferencePrice>;
}>();
const priceRows = computed(() => {
  const data = priceData.value;
  if (!data) {
    return [];
  }
  return data.items.map((item) => {
    const market = basisPrice(data.stats.get(item.typeID), priceBasis.value);
    // 市场上没有卖单时退回 CCP 参考价
    const unit = market > 0 ? market : (data.references.get(item.typeID)?.averagePrice ?? 0);
    return { ...item, name: typeName(item.typeID), unit, total: unit * item.quantity };
  });
});
const priceTotal = computed(() => priceRows.value.reduce((sum, row) => sum + row.total, 0));
const priceLoading = ref(false);
let priceCacheKey = '';
const PRICE_DELAY_MS = 400;

const priceItems = computed(() => {
  const map = new Map<number, number>();
  const add = (typeID: number, quantity = 1) => {
    map.set(typeID, (map.get(typeID) ?? 0) + quantity);
  };
  if (hasShip.value) {
    add(fit.value.ship.type_id);
  }
  for (const item of fit.value.items) {
    add(item.type_id, item.quantity ?? 1);
    if (item.charge?.type_id) {
      add(item.charge.type_id);
    }
  }
  return [...map].map(([typeID, quantity]) => ({ typeID, quantity }));
});

const priceKey = computed(
  () => `${JSON.stringify(marketStore.location)}:${JSON.stringify(priceItems.value)}`,
);
let priceToken = 0;

const loadPrice = async () => {
  const key = priceKey.value;
  if (priceItems.value.length === 0) {
    priceToken++;
    priceData.value = undefined;
    priceCacheKey = '';
    priceLoading.value = false;
    return;
  }
  if (key === priceCacheKey && priceRows.value.length > 0) {
    return;
  }
  const token = ++priceToken;
  const items = priceItems.value;
  priceLoading.value = true;
  try {
    const ids = items.map((item) => item.typeID);
    const [stats, references] = await Promise.all([
      getMarketStatsBatch(marketStore.location, ids).catch(() => new Map<number, MarketStats>()),
      getReferencePrices().catch(() => new Map<number, ReferencePrice>()),
    ]);
    // 请求期间装配又变了，旧结果丢掉
    if (token !== priceToken) {
      return;
    }
    priceData.value = { items, stats, references };
    // 两个来源都没拿到价格时不缓存，下次打开估价时重试
    priceCacheKey = stats.size > 0 || references.size > 0 ? key : '';
  } finally {
    if (token === priceToken) {
      priceLoading.value = false;
    }
  }
};

/** 装配或市场地点变化后自动估价；连续修改只请求最后一次 */
let priceTimer: ReturnType<typeof setTimeout> | undefined;
watch(priceKey, () => {
  clearTimeout(priceTimer);
  priceTimer = setTimeout(() => void loadPrice(), PRICE_DELAY_MS);
});
onBeforeUnmount(() => clearTimeout(priceTimer));

const copyMultibuy = async () => {
  if (priceRows.value.length === 0) {
    return;
  }
  const text = priceRows.value.map((row) => `${row.name} ${row.quantity}`).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    flash(i18n.t('fitting.window.multibuyCopied'));
  } catch (err) {
    flash(err instanceof Error ? err.message : String(err));
  }
};

/** 估价模块被关掉时没有人处理这个事件，按钮就不显示 */
const canAppraise = computed(() => hasListeners('items:appraise'));
const openPriceAppraisal = () => {
  if (priceRows.value.length === 0) {
    return;
  }
  emit('items:appraise', {
    items: priceRows.value.map((row) => ({ typeID: row.typeID, name: row.name, quantity: row.quantity })),
  });
};

/** 浏览器船体过滤：当前舰船类型/船组/改装件尺寸 */
const browserShip = computed<ShipInfo | undefined>(() => {
  const row = indexByType.value.get(fit.value.ship.type_id);
  if (!row) {
    return undefined;
  }
  const rigSize = shipDogma.value?.dogmaAttributes.find(
    (entry) => entry.attributeID === 1547,
  )?.value;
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

const implantCount = computed(
  () => fit.value.items.filter((item) => item.slot.type === 'implant').length,
);
const boosterCount = computed(
  () => fit.value.items.filter((item) => item.slot.type === 'booster').length,
);

const bayChips = computed<{ key: BayKey; icon: string; label: string; value: string }[]>(() => {
  const chips: { key: BayKey; icon: string; label: string; value: string }[] = [
    {
      key: 'cargo',
      icon: '▣',
      label: i18n.t('fitting.window.dock.cargo'),
      value: `${fixedNumber(bays.value.cargo, 1)} / ${fixedNumber(bays.value.cargoCapacity, 1)} m³`,
    },
    {
      key: 'drones',
      icon: '✈',
      label: i18n.t('fitting.window.dock.drones'),
      value: `${fixedNumber(bays.value.drone, 1)} / ${fixedNumber(bays.value.droneCapacity, 1)} m³`,
    },
  ];
  if (bays.value.fighterCapacity > 0) {
    chips.push({
      key: 'fighters',
      icon: '✦',
      label: i18n.t('fitting.window.dock.fighters'),
      value: `${fixedNumber(bays.value.fighter, 1)} / ${fixedNumber(bays.value.fighterCapacity, 1)} m³`,
    });
  }
  chips.push(
    {
      key: 'implants',
      icon: '◇',
      label: i18n.t('fitting.window.dock.implants'),
      value: `${implantCount.value}/10`,
    },
    {
      key: 'boosters',
      icon: '✧',
      label: i18n.t('fitting.window.dock.boosters'),
      value: `${boosterCount.value}`,
    },
  );
  return chips;
});

const openBay = (key: BayKey) => {
  bayPopup.value = key;
  baySnapshot = JSON.parse(JSON.stringify(fit.value)) as EsfFit;
};

const closeBay = () => {
  if (bayPopup.value && baySnapshot && !fitsEqual(fit.value, baySnapshot)) {
    history.record(fit.value, 'bay edit');
    persist();
  }
  bayPopup.value = undefined;
  baySnapshot = undefined;
};

const toggleBay = (key: BayKey) => {
  if (bayPopup.value === key) {
    closeBay();
    return;
  }
  closeBay();
  openBay(key);
};

const toggleViewMode = () => {
  closeBay();
  viewMode.value = viewMode.value === 'ring' ? 'list' : 'ring';
  try {
    localStorage.setItem('fitting-view-mode', viewMode.value);
  } catch {
    // 忽略存储失败
  }
};

/* ---------- 无人机 ---------- */
const drones = computed(() => droneStacks(fit.value));
const fighters = computed(() => fighterStacks(fit.value));
const droneAllocation = computed(() =>
  allocateDrones(drones.value, conditions.activeDrones.value, launchLimits.value),
);
const fighterAllocation = computed(() =>
  allocateFighters(fighters.value, conditions.activeFighters.value, launchLimits.value),
);
const droneActiveCount = (typeID: number): number => droneAllocation.value.counts[typeID] ?? 0;
const droneMaxActive = (typeID: number): number => droneAllocation.value.max[typeID] ?? 0;
const fighterActiveCount = (typeID: number): number => fighterAllocation.value.counts[typeID] ?? 0;
const fighterMaxActive = (typeID: number): number => fighterAllocation.value.max[typeID] ?? 0;
/** 某个增效剂打开的副作用：用户没动过时沿用装配自带的（ESF 链接可以带副作用） */
const boosterSideEffects = (typeID: number): number[] =>
  conditions.boosterSideEffectIDs.value[typeID] ??
  fit.value.items.find((item) => item.slot.type === 'booster' && item.type_id === typeID)
    ?.booster_side_effects ??
  [];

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

const boosterSlotOf = (typeID: number): number => {
  const slot = indexByType.value.get(typeID)?.[13] ?? 0;
  return typeof slot === 'number' && slot > 0 ? slot : 1;
};

const bayUpdate = (mutate: (current: EsfFit) => EsfFit, label: string) =>
  updateFit(mutate, label, { recordHistory: !bayPopup.value });

const onDockAction = (action: DockAction) => {
  switch (action.type) {
    case 'addCargo':
      bayUpdate((current) => addCargo(current, action.typeID), 'cargo');
      break;
    case 'setCargo':
      bayUpdate(
        (current) => setCargoQuantity(current, action.typeID, action.quantity),
        'cargo quantity',
      );
      break;
    case 'removeCargo':
      bayUpdate((current) => removeCargo(current, action.typeID), 'cargo');
      break;
    case 'addDrone':
      bayUpdate((current) => addDrone(current, action.typeID), 'drone');
      break;
    case 'setDrone':
      bayUpdate(
        (current) => setDroneQuantity(current, action.typeID, action.quantity),
        'drone quantity',
      );
      break;
    case 'setDroneActive':
      conditions.setDroneActive(action.typeID, action.quantity);
      break;
    case 'removeDrone':
      bayUpdate((current) => removeDrone(current, action.typeID), 'drone');
      break;
    case 'addImplant': {
      const index = freeImplantIndex();
      if (index < 0) {
        flash(i18n.t('fitting.window.dock.fullImplants'));
        return;
      }
      bayUpdate((current) => setImplant(current, index, action.typeID), 'implant');
      break;
    }
    case 'removeImplant':
      bayUpdate((current) => clearImplantToCargo(current, action.index), 'implant to cargo');
      break;
    case 'addBooster': {
      const index = boosterSlotOf(action.typeID);
      bayUpdate((current) => setBooster(current, index, action.typeID), 'booster');
      break;
    }
    case 'removeBooster':
      bayUpdate((current) => clearBoosterToCargo(current, action.index), 'booster to cargo');
      break;
    case 'setBoosterSideEffect': {
      const others = boosterSideEffects(action.typeID).filter((id) => id !== action.effectID);
      conditions.boosterSideEffectIDs.value = {
        ...conditions.boosterSideEffectIDs.value,
        [action.typeID]: action.enabled ? [...others, action.effectID] : others,
      };
      persist();
      break;
    }
    case 'addFighter':
      bayUpdate((current) => addFighter(current, action.typeID), 'fighter');
      break;
    case 'setFighter':
      bayUpdate(
        (current) => setFighterQuantity(current, action.typeID, action.quantity),
        'fighter quantity',
      );
      break;
    case 'setFighterActive':
      conditions.activeFighters.value = {
        ...conditions.activeFighters.value,
        [action.typeID]: Math.max(0, Math.round(action.quantity)),
      };
      void recalculate();
      break;
    case 'removeFighter':
      bayUpdate((current) => removeFighter(current, action.typeID), 'fighter');
      break;
  }
};

/* ---------- 计算 ---------- */
let calcToken = 0;

const recalculate = async () => {
  // 先换 token：切到空标签页后，上一艘船还没返回的结果要丢掉
  const token = ++calcToken;
  if (!hasShip.value) {
    stats.value = undefined;
    launchLimits.value = undefined;
    violations.value = [];
    calcError.value = undefined;
    return;
  }
  if (engineStatus.value !== 'ready') {
    return;
  }
  try {
    // 发送请求数量，超限部分由 Worker 按当前这艘船的限制裁掉
    const requested = (
      stacks: { typeID: number }[],
      counts: Record<number, number>,
    ): { typeID: number; count: number }[] =>
      stacks
        .map(({ typeID }) => ({ typeID, count: counts[typeID] ?? 0 }))
        .filter((entry) => entry.count > 0);
    const activeDrones = requested(drones.value, conditions.activeDrones.value);
    const activeFighters = requested(fighters.value, conditions.activeFighters.value);

    const boosterEffects = fit.value.items
      .filter((item) => item.slot.type === 'booster' && item.state !== 'offline')
      .map((item) => ({
        typeID: item.type_id,
        effects: [...boosterSideEffects(item.type_id)],
      }));

    const result = await getEngineClient().calculate({
      // Vue 的 reactive 代理不能 structured-clone，发送前转成纯数据
      fit: JSON.parse(
        JSON.stringify(stripTemplateAbyssal(fit.value, abyssalTypes.value)),
      ) as EsfFit,
      skills: { ...skillStore.skills },
      environment: {
        damage_profile: conditions.damageProfile.value,
        reactive_armor: conditions.reactiveAdapt.value ? 'damage_profile' : 'do_not_adapt',
        security: FITTING_SECURITY,
      },
      drones: activeDrones,
      fighters: activeFighters,
      boosterEffects,
      validate: true,
    });
    if (token !== calcToken) {
      return;
    }
    stats.value = result.stats;
    violations.value = result.violations;
    launchLimits.value = result.limits;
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

/* ---------- 多 Tab 持久化 ---------- */
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const syncActiveTab = () => {
  const tab = activeTab.value;
  if (!tab) {
    return;
  }
  tab.name = fitName.value;
  tab.fit = clone(fit.value);
  tab.history = history.exportState(30);
  tab.savedId = activeId.value;
  tab.activeDrones = { ...conditions.activeDrones.value };
  tab.activeFighters = { ...conditions.activeFighters.value };
  tab.boosterSideEffectIDs = { ...conditions.boosterSideEffectIDs.value };
};

const persistTabs = () => {
  if (typeof localStorage === 'undefined') {
    return;
  }
  syncActiveTab();
  try {
    localStorage.setItem(
      TABS_KEY,
      JSON.stringify({
        tabs: tabs.value.map((tab) => ({ ...tab, fit: clone(tab.fit) })),
        activeTabId: activeTabId.value,
      }),
    );
  } catch {
    // 忽略存储错误
  }
};

const persist = () => persistTabs();
const flushTabs = () => persistTabs();

const loadTab = (tab: FitTab) => {
  const { fit: loaded, launched } = normalizeBays(clone(tab.fit));
  // 上一艘船的统计和限制不能用在这一艘上
  if (loaded.ship.type_id !== fit.value.ship.type_id) {
    stats.value = undefined;
    launchLimits.value = undefined;
    violations.value = [];
  }
  fit.value = loaded;
  fitName.value = tab.name;
  activeId.value = tab.savedId;
  if (!history.restoreState(tab.history)) {
    history.reset(fit.value, 'restore');
  }
  conditions.activeDrones.value = { ...tab.activeDrones };
  conditions.activeFighters.value = { ...tab.activeFighters, ...launched };
  conditions.boosterSideEffectIDs.value = { ...tab.boosterSideEffectIDs };
  selected.value = [];
  slotFilter.value = undefined;
  void recalculate();
};

const activateTab = (id: string) => {
  if (id === activeTabId.value) {
    return;
  }
  closeBay();
  const target = tabs.value.find((tab) => tab.id === id);
  if (!target) {
    return;
  }
  syncActiveTab();
  activeTabId.value = id;
  loadTab(target);
  persistTabs();
};

const createTabId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(16).slice(2)}`;

const newTab = (initial?: {
  fit?: EsfFit;
  name?: string;
  savedId?: string;
  history?: FitHistoryEntry[];
  activeFighters?: Record<number, number>;
}) => {
  closeBay();
  if (tabs.value.length >= MAX_TABS) {
    flash(i18n.t('fitting.window.maxTabs'));
    return undefined;
  }
  syncActiveTab();
  const { fit: emptyFit, launched } = normalizeBays(
    initial?.fit ?? ({ ship: { type_id: EMPTY_SHIP }, items: [] } as EsfFit),
  );
  const tab: FitTab = {
    id: createTabId(),
    name: initial?.name ?? i18n.t('fitting.window.newFit'),
    fit: clone(emptyFit),
    history: {
      entries: initial?.history ?? [{ fit: clone(emptyFit), label: 'initial', at: Date.now() }],
      index: (initial?.history?.length ?? 1) - 1,
    },
    savedId: initial?.savedId,
    activeDrones: {},
    activeFighters: { ...launched, ...initial?.activeFighters },
    boosterSideEffectIDs: {},
  };
  tabs.value = [...tabs.value, tab];
  activeTabId.value = tab.id;
  loadTab(tab);
  persistTabs();
  return tab;
};

const closeTab = (id: string) => {
  closeBay();
  syncActiveTab();
  const index = tabs.value.findIndex((tab) => tab.id === id);
  if (index < 0) {
    return;
  }
  const wasActive = id === activeTabId.value;
  const next = tabs.value[index + 1] ?? tabs.value[index - 1];
  tabs.value = tabs.value.filter((tab) => tab.id !== id);
  if (tabs.value.length === 0) {
    activeTabId.value = undefined;
    fit.value = { ship: { type_id: EMPTY_SHIP }, items: [] } as EsfFit;
    fitName.value = i18n.t('fitting.window.newFit');
    activeId.value = undefined;
    selected.value = [];
    history.reset(fit.value, 'empty');
    stats.value = undefined;
    launchLimits.value = undefined;
    violations.value = [];
    persistTabs();
    return;
  }
  if (wasActive) {
    activeTabId.value = next!.id;
    loadTab(next!);
  }
  persistTabs();
};

const restoreTabs = () => {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    const raw = localStorage.getItem(TABS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { tabs?: FitTab[]; activeTabId?: string };
      const restored = (parsed.tabs ?? []).filter(
        (tab) => tab && typeof tab.id === 'string' && tab.fit?.ship && Array.isArray(tab.fit.items),
      );
      if (restored.length > 0) {
        tabs.value = restored.map((tab) => ({
          ...tab,
          history: tab.history ?? { entries: [], index: 0 },
          activeDrones: tab.activeDrones ?? {},
          activeFighters: tab.activeFighters ?? {},
          boosterSideEffectIDs: tab.boosterSideEffectIDs ?? {},
        }));
        const active = restored.find((tab) => tab.id === parsed.activeTabId) ?? restored[0]!;
        activeTabId.value = active.id;
        loadTab(active);
      }
      return;
    }
    // 兼容旧版单装配
    const legacy = localStorage.getItem(CURRENT_KEY);
    if (!legacy) {
      return;
    }
    const parsed = JSON.parse(legacy) as {
      fit?: EsfFit;
      name?: string;
      history?: { entries?: FitHistoryEntry[]; index?: number };
    };
    if (parsed.fit?.ship?.type_id && Array.isArray(parsed.fit.items)) {
      newTab({
        fit: parsed.fit,
        name: parsed.name,
        history: parsed.history?.entries,
      });
    }
  } catch {
    // 忽略损坏存储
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
  // 旧版本记录的历史里可能还有放在发射管里的舰载机
  fit.value = normalizeBays(next).fit;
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

const openSnapshot = () => {
  snapshotName.value = i18n.t('fitting.window.snapshotDefault', {
    time: new Date().toLocaleTimeString(),
  });
  showSnapshot.value = true;
};

const saveSnapshot = () => {
  if (!activeTab.value) {
    return;
  }
  history.recordSnapshot(fit.value, snapshotName.value.trim() || 'Snapshot');
  showSnapshot.value = false;
  persistTabs();
  flash(i18n.t('fitting.window.snapshotSaved'));
};

/** 有选中文字时 Ctrl+C 要留给浏览器复制 */
const hasTextSelection = (): boolean => (window.getSelection()?.toString() ?? '') !== '';

/** Ctrl+V：读剪贴板，用自动识别直接导入；失败时打开导入窗口，带着内容和错误 */
const pasteImport = async () => {
  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch {
    flash(i18n.t('fitting.window.clipboardDenied'));
    return;
  }
  if (text.trim() === '') {
    flash(i18n.t('fitting.window.clipboardEmpty'));
    return;
  }
  importFormat.value = 'auto';
  importText.value = text;
  await importFit();
  if (importError.value) {
    showImport.value = true;
  }
};

const onKeydown = (event: KeyboardEvent) => {
  if (!(event.ctrlKey || event.metaKey) || isTextEditingTarget(event.target)) {
    return;
  }
  const key = event.key.toLowerCase();
  if ((key === 'c' || key === 'v') && !event.altKey && !event.shiftKey) {
    if (!event.repeat && !hasTextSelection()) {
      event.preventDefault();
      if (key === 'c') {
        if (hasShip.value && !showExport.value) {
          openExport();
        }
      } else if (!showImport.value) {
        void pasteImport();
      }
    }
    return;
  }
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
  closeBay();
  // 开满标签页时直接放弃，不能改到当前装配上
  if (newFitTarget(tabs.value.length, activeTab.value && fit.value) !== 'reuse' && !newTab()) {
    return;
  }
  updateFit((current) => setShip(current, typeID));
  selected.value = [];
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
      fit: JSON.parse(
        JSON.stringify(stripTemplateAbyssal(candidate, abyssalTypes.value)),
      ) as EsfFit,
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
  if (!hasShip.value) {
    flash(i18n.t('fitting.window.emptyShipTitle'));
    return false;
  }
  const dogma = await getTypeDogma(typeID);
  const state: State = dogma?.dogmaEffects.some((effect) => effect.isDefault) ? 'active' : 'online';
  const candidate = setModule(fit.value, kind, index, typeID, state);
  const blocked = await validateCandidate(candidate);
  if (blocked) {
    flash(violationText(blocked));
    return false;
  }
  updateFit(() => candidate, label);
  selected.value = [{ kind, index }];
  return true;
};

const onModule = async (typeID: number, categoryID: number) => {
  if (!hasShip.value) {
    flash(i18n.t('fitting.window.emptyShipTitle'));
    return;
  }
  if (bayPopup.value) {
    closeBay();
  }
  if (categoryID === 18) {
    updateFit((current) => addDrone(current, typeID));
    flash(i18n.t('fitting.window.droneAdded', { name: typeName(typeID) }));
    return;
  }
  if ([22, 23, 65, 66].includes(categoryID)) {
    updateFit((current) => addCargo(current, typeID), 'cargo');
    flash(i18n.t('fitting.window.cargoAdded', { name: typeName(typeID) }));
    return;
  }
  if (categoryID === 87) {
    updateFit((current) => addFighter(current, typeID), 'fighter');
    flash(i18n.t('fitting.window.fighterAdded', { name: typeName(typeID) }));
    return;
  }
  if (categoryID === 20) {
    const groupID = indexByType.value.get(typeID)?.[2];
    if (groupID === 303) {
      const index = boosterSlotOf(typeID);
      updateFit((current) => setBooster(current, index, typeID), 'booster');
    } else {
      const index = freeImplantIndex();
      if (index < 0) {
        flash(i18n.t('fitting.window.dock.fullImplants'));
        return;
      }
      updateFit((current) => setImplant(current, index, typeID), 'implant');
    }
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
    primarySelected.value?.kind === kind && primarySelected.value.index < total
      ? primarySelected.value.index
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
    groups: [604, 605, 606, 609, 610]
      .map((id) => attributes.get(id))
      .filter((value): value is number => value !== undefined),
    size: attributes.get(128),
  };
};

/** 弹药自身的 group/size，用于批量装载 */
const chargeSpecOf = async (typeID: number) => {
  const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
  if (!type) {
    return undefined;
  }
  const size = dogma?.dogmaAttributes.find((entry) => entry.attributeID === 128)?.value;
  return { groupID: type.groupID, size };
};

/** 拖到大圈空白：装进所有兼容的已装武器 */
const applyChargeToAll = async (typeID: number) => {
  const spec = await chargeSpecOf(typeID);
  if (!spec) {
    return;
  }
  const moduleIDs = [
    ...new Set(
      fit.value.items
        .filter((item) => ['high', 'medium', 'low'].includes(item.slot.type))
        .map((item) => item.type_id),
    ),
  ];
  const dogmas = new Map<number, SdeTypeDogma | undefined>();
  await Promise.all(
    moduleIDs.map(async (id) => {
      dogmas.set(id, await getTypeDogma(id).catch(() => undefined));
    }),
  );
  const fits = (id: number): boolean => {
    const dogma = dogmas.get(id);
    const attributes = new Map(
      (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
    );
    return groupsOf(attributes).length > 0 && chargeFits({ attributes }, spec);
  };
  let applied = 0;
  const next = {
    ...fit.value,
    items: fit.value.items.map((item) => {
      if (!['high', 'medium', 'low'].includes(item.slot.type) || !fits(item.type_id)) {
        return item;
      }
      applied += 1;
      return { ...item, charge: { type_id: typeID } };
    }),
  };
  if (applied === 0) {
    flash(i18n.t('fitting.window.noCompatibleCharge'));
    return;
  }
  updateFit(() => next, 'load charge');
};

const groupsOf = (attributes: Map<number, number>): number[] =>
  [604, 605, 606, 609, 610]
    .map((id) => attributes.get(id))
    .filter((value): value is number => value !== undefined);

/** 当前选中的装备能装的弹药（用来过滤弹药标签） */
const chargeContext = computed(() => {
  const slot = primarySelected.value;
  const item = slot ? itemAt(fit.value, slot.kind, slot.index) : undefined;
  if (!item || !selectedDogma.value) {
    return undefined;
  }
  const { groups, size } = chargeAttributes(selectedDogma.value);
  return groups.length > 0 ? { groups, size, moduleName: typeName(item.type_id) } : undefined;
});

/** 环里能装弹药的装备（按类型去重），弹药标签用它们的图标做过滤 */
const chargeModules = ref<
  { typeID: number; groups: number[]; size?: number; moduleName: string }[]
>([]);
watch(
  () =>
    [
      ...new Set(
        fit.value.items
          .filter((i) => ['high', 'medium', 'low'].includes(i.slot.type))
          .map((i) => i.type_id),
      ),
    ].join(','),
  async (key) => {
    const ids = key ? key.split(',').map(Number) : [];
    const list = await Promise.all(
      ids.map(async (typeID) => {
        const { groups, size } = chargeAttributes(await getTypeDogma(typeID));
        return groups.length > 0
          ? { typeID, groups, size, moduleName: typeName(typeID) }
          : undefined;
      }),
    );
    chargeModules.value = list.filter(
      (entry): entry is NonNullable<typeof entry> => entry !== undefined,
    );
  },
  { immediate: true },
);

watch(
  () =>
    primarySelected.value
      ? itemAt(fit.value, primarySelected.value.kind, primarySelected.value.index)?.type_id
      : undefined,
  async (typeID) => {
    selectedDogma.value = typeID ? await getTypeDogma(typeID) : undefined;
  },
  { immediate: true },
);

const onCharge = (typeID: number) => {
  const slot = primarySelected.value;
  if (!slot || !itemAt(fit.value, slot.kind, slot.index)) {
    flash(i18n.t('fitting.window.pickModuleFirst'));
    return;
  }
  updateFit((current) => setCharge(current, slot.kind, slot.index, typeID));
  if (mode.value === 'mobile') {
    showBrowser.value = false;
  }
};

const slotKeyOf = (slot: { kind: RackKind; index: number }) => `${slot.kind}-${slot.index}`;

const isSlotSelected = (kind: RackKind, index: number): boolean =>
  selected.value.some((slot) => slot.kind === kind && slot.index === index);

const clampState = (item: { type_id: number }, next: State): State => {
  if (next === 'active' && !caps.value?.activatable.has(item.type_id)) {
    return 'online';
  }
  if (next === 'overload') {
    if (caps.value?.heatable.has(item.type_id)) {
      return 'overload';
    }
    return caps.value?.activatable.has(item.type_id) ? 'active' : 'online';
  }
  return next;
};

/** 应用状态到一组槽位；隐身逻辑：开隐身会关掉其它装备，隐身期间其它装备不能开启 */
const applyStateToSlots = (slots: { kind: RackKind; index: number }[], next: State) => {
  const entries = slots
    .map((slot) => ({ slot, item: itemAt(fit.value, slot.kind, slot.index) }))
    .filter(
      (
        entry,
      ): entry is {
        slot: { kind: RackKind; index: number };
        item: NonNullable<typeof entry.item>;
      } => Boolean(entry.item),
    );
  if (entries.length === 0) {
    return;
  }
  const keys = new Set(entries.map((entry) => slotKeyOf(entry.slot)));
  const activating = next === 'active' || next === 'overload';
  const cloakTarget = entries.some((entry) => cloakTypes.value.has(entry.item.type_id));
  const otherCloakActive = fit.value.items.some(
    (item) =>
      !keys.has(`${item.slot.type}-${'index' in item.slot ? item.slot.index : ''}`) &&
      (item.state === 'active' || item.state === 'overload') &&
      cloakTypes.value.has(item.type_id),
  );
  if (!cloakTarget && activating && otherCloakActive) {
    flash(i18n.t('fitting.window.cloakActive'));
    return;
  }
  const wanted = new Map<string, State>();
  for (const entry of entries) {
    wanted.set(slotKeyOf(entry.slot), clampState(entry.item, next));
  }
  const cloakActivating = cloakTarget && activating;
  updateFit(
    (current) => ({
      ...current,
      items: current.items.map((item) => {
        const key = `${item.slot.type}-${'index' in item.slot ? item.slot.index : ''}`;
        const state = wanted.get(key);
        if (state) {
          return { ...item, state };
        }
        if (cloakActivating && (item.state === 'active' || item.state === 'overload')) {
          return { ...item, state: 'online' };
        }
        return item;
      }),
    }),
    cloakActivating ? 'cloak' : 'state',
    { recordHistory: false },
  );
};

let slotTimer: number | undefined;

const cancelSlotTimer = () => {
  if (slotTimer !== undefined) {
    window.clearTimeout(slotTimer);
    slotTimer = undefined;
  }
};

const nextStateFor = (item: { type_id: number; state: State }, reverse: boolean): State => {
  const order: State[] = ['offline', 'online', 'active', 'overload'];
  let index = order.indexOf(item.state);
  for (let step = 0; step < order.length; step++) {
    index = (index + (reverse ? -1 : 1) + order.length) % order.length;
    const candidate = order[index]!;
    if (candidate === 'active' && !caps.value?.activatable.has(item.type_id)) {
      continue;
    }
    if (candidate === 'overload' && !caps.value?.heatable.has(item.type_id)) {
      continue;
    }
    return candidate;
  }
  return item.state;
};

const cycleState = (kind: RackKind, index: number, reverse: boolean) => {
  const item = itemAt(fit.value, kind, index);
  if (!item) {
    return;
  }
  const slots = selected.value.some((slot) => slot.kind === kind && slot.index === index)
    ? selected.value
    : [{ kind, index }];
  applyStateToSlots(slots, nextStateFor(item, reverse));
};

const cycleSlotState = (kind: RackKind, index: number, reverse: boolean) => {
  cycleState(kind, index, reverse);
};

/** 单击：延迟 220ms 执行开关，避免和双击选中冲突 */
const onSlotActivate = (kind: RackKind, index: number, event: MouseEvent) => {
  const item = itemAt(fit.value, kind, index);
  const inSelection = isSlotSelected(kind, index);

  if (selected.value.length > 0 && !inSelection) {
    cancelSlotTimer();
    selected.value = [...selected.value, { kind, index }];
    slotFilter.value = kind;
    return;
  }

  if (!item) {
    return;
  }
  if (event.shiftKey) {
    cancelSlotTimer();
    cycleSlotState(kind, index, true);
    return;
  }
  cancelSlotTimer();
  slotTimer = window.setTimeout(() => {
    slotTimer = undefined;
    cycleSlotState(kind, index, false);
  }, 220);
};

const clearSelection = () => {
  cancelSlotTimer();
  selected.value = [];
};

/** 双击：进入选择模式；再次双击已选中项则全选同型装备/槽位 */
const onSlotInspect = (kind: RackKind, index: number) => {
  cancelSlotTimer();
  const item = itemAt(fit.value, kind, index);
  const wasSelected = isSlotSelected(kind, index);
  if (wasSelected) {
    if (item) {
      const ids = new Set(
        fit.value.items
          .filter((entry) => entry.type_id === item.type_id && 'index' in entry.slot)
          .map((entry) => ({
            kind: entry.slot.type as RackKind,
            index: (entry.slot as { index: number }).index,
          })),
      );
      selected.value = ids.size > 0 ? [...ids] : [{ kind, index }];
    } else {
      selected.value = Array.from({ length: counts.value[kind] }, (_, slotIndex) => ({
        kind,
        index: slotIndex,
      })).filter((slot) => !itemAt(fit.value, slot.kind, slot.index));
    }
  } else {
    selected.value = [{ kind, index }];
  }
  slotFilter.value = kind;
  openBrowser('modules');
  if (mode.value !== 'desktop') {
    showBrowser.value = true;
  }
};

/** 拖放：浏览器 → 槽位；槽位 → 同类型槽位（移动/替换） */
const onSlotDrop = async (kind: RackKind, index: number, payload: SlotDropPayload) => {
  if (payload.kind === 'type') {
    if (payload.categoryID === 8) {
      const target = itemAt(fit.value, kind, index);
      const spec = await chargeSpecOf(payload.typeID);
      if (!target || !spec) {
        flash(i18n.t('fitting.window.noCompatibleCharge'));
        return;
      }
      const dogma = await getTypeDogma(target.type_id);
      const attributes = new Map(
        (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
      );
      if (groupsOf(attributes).length === 0 || !chargeFits({ attributes }, spec)) {
        flash(i18n.t('fitting.window.noCompatibleCharge'));
        return;
      }
      updateFit((current) => setCharge(current, kind, index, payload.typeID), 'load charge');
      return;
    }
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
  selected.value = [{ kind, index }];
};

const onListDrop = (kind: RackKind, index: number, payload: unknown) => {
  void onSlotDrop(kind, index, payload as SlotDropPayload);
};

/** 拖到圆环空白 / 拖离槽位：浏览器装备自动进第一个可用槽，已装装备卸下 */
const onLooseDrop = async (payload: SlotDropPayload) => {
  if (payload.kind === 'slot') {
    onUnfitDrop(payload);
    return;
  }
  if (payload.categoryID === 8) {
    await applyChargeToAll(payload.typeID);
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
  updateFit((current) => clearSlot(current, payload.fromKind!, payload.fromIndex!), 'unfit module');
  selected.value = [];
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
  if (!isSlotSelected(kind, index)) {
    selected.value = [{ kind, index }];
  }
  const selectedEntries = selected.value
    .map((slot) => ({ slot, item: itemAt(fit.value, slot.kind, slot.index) }))
    .filter(
      (
        entry,
      ): entry is {
        slot: { kind: RackKind; index: number };
        item: NonNullable<typeof entry.item>;
      } => Boolean(entry.item),
    );
  if (selectedEntries.length === 0) {
    return;
  }
  variants.value = [];
  similar.value = [];
  menu.kind = kind;
  menu.index = index;
  menu.x = event.clientX;
  menu.y = event.clientY;
  menu.show = false;

  const first = selectedEntries[0]!.item;
  const sameType = selectedEntries.every((entry) => entry.item.type_id === first.type_id);
  if (sameType) {
    const row = indexByType.value.get(first.type_id);
    if (row) {
      const [bases, marketGroups] = await Promise.all([
        loadAbyssalBases().catch(() => new Map<number, number[]>()),
        getMarketGroupMap().catch(() => new Map<number, SdeMarketGroup>()),
      ]);
      const lists = menuLists({
        row,
        rows: indexByType.value.values(),
        abyssalBases: bases,
        marketParent: new Map([...marketGroups].map(([id, group]) => [id, group.parentGroupID])),
      });
      const variantsRows = lists.variants.map((id) => indexByType.value.get(id)!);
      // 相似只保留能通过“添加装备”同一套校验（validateCandidate）装上去的：
      // 舰船/船组限制、槽位、改装件尺寸、数量限制等；CPU/PG/技能不足不阻断，所以不过滤
      const fittable = async (typeID: number): Promise<boolean> => {
        let candidate = fit.value;
        for (const entry of selectedEntries) {
          candidate = setModule(
            candidate,
            entry.slot.kind,
            entry.slot.index,
            typeID,
            entry.item.state,
          );
        }
        return !(await validateCandidate(candidate));
      };
      const similarIds: number[] = [];
      for (let i = 0; i < lists.similar.length; i += 8) {
        const batch = lists.similar.slice(i, i + 8);
        const flags = await Promise.all(batch.map(fittable));
        batch.forEach((id, n) => flags[n] && similarIds.push(id));
      }
      const similarRows = similarIds.map((id) => indexByType.value.get(id)!);

      const named = async (entries: FittingIndexRow[]) =>
        Promise.all(
          entries.map(async (entry) => {
            const type = await getType(entry[0]).catch(() => undefined);
            return {
              typeID: entry[0],
              name: type ? pickLocale(type.name, lang.value) : String(entry[0]),
              meta: entry[3] ?? 0,
              group: pickLocale(marketGroups.get(entry[4])?.name, lang.value),
            };
          }),
        );

      const [variantList, similarList] = await Promise.all([
        named(variantsRows),
        named(similarRows),
      ]);
      variantList.sort((a, b) => a.meta - b.meta || a.name.localeCompare(b.name, lang.value));
      similarList.sort(
        (a, b) =>
          a.group.localeCompare(b.group, lang.value) || a.name.localeCompare(b.name, lang.value),
      );
      variants.value = variantList;
      similar.value = similarList;
    }
  }
  menu.show = true;
};

const onSelectRow = (kind: RackKind, index: number, event: MouseEvent) => {
  selected.value = [{ kind, index }];
  slotFilter.value = kind;
  if (!itemAt(fit.value, kind, index)) {
    openBrowser('modules');
    return;
  }
  openMenu(kind, index, event.clientX, event.clientY);
};

const menuSelectedEntries = computed(() =>
  selected.value
    .map((slot) => ({ slot, item: itemAt(fit.value, slot.kind, slot.index) }))
    .filter(
      (
        entry,
      ): entry is {
        slot: { kind: RackKind; index: number };
        item: NonNullable<typeof entry.item>;
      } => Boolean(entry.item),
    ),
);

const menuSameType = computed(() => {
  const items = menuSelectedEntries.value;
  return items.length > 0 && items.every((entry) => entry.item.type_id === items[0]!.item.type_id);
});

const supportsState = (item: { type_id: number }, state: State): boolean => {
  if (state === 'offline' || state === 'online') {
    return true;
  }
  if (state === 'active') {
    return caps.value?.activatable.has(item.type_id) ?? false;
  }
  return caps.value?.heatable.has(item.type_id) ?? false;
};

/** 变种/相似列表的单项：名字前带该装备的图标（默认样式） */
const menuTypeOption = (variant: { typeID: number; name: string }) => ({
  label: variant.name,
  key: `variant:${variant.typeID}`,
  icon: () =>
    h('img', {
      src: getImageUrl({ id: variant.typeID, category: 'types', variation: 'icon', size: 32 }),
      alt: '',
      loading: 'lazy',
      draggable: false,
      style: 'width:24px;height:24px;display:block;',
    }),
});

const menuOptions = computed(() => {
  const items = menuSelectedEntries.value.map((entry) => entry.item);
  const options: {
    label: string;
    key: string;
    disabled?: boolean;
    children?: { label: string; key: string; icon?: () => VNodeChild }[];
  }[] = [];

  for (const state of ['online', 'active', 'overload', 'offline'] as State[]) {
    if (!items.every((item) => supportsState(item, state))) {
      continue;
    }
    const checked = items.every((item) => {
      if (state === 'online') {
        return item.state !== 'offline';
      }
      if (state === 'active') {
        return item.state === 'active' || item.state === 'overload';
      }
      return item.state === state;
    });
    options.push({
      label: `${stateLabels.value[state]}${checked ? ' ✓' : ''}`,
      key: `state:${state}`,
    });
  }

  if (items.length > 0 && items.every((item) => Boolean(item.charge))) {
    options.push({ label: i18n.t('fitting.window.removeCharge'), key: 'charge:remove' });
  }
  if (menuSameType.value && variants.value.length > 0) {
    options.push({
      label: i18n.t('fitting.window.variants'),
      key: 'variants',
      children: variants.value.map(menuTypeOption),
    });
  }
  if (menuSameType.value && similar.value.length > 0) {
    // 相似的范围较大，按市场分组放进子目录；只有一个分组时不再多套一层
    const byGroup = new Map<string, typeof similar.value>();
    for (const entry of similar.value) {
      const list = byGroup.get(entry.group) ?? [];
      list.push(entry);
      byGroup.set(entry.group, list);
    }
    options.push({
      label: i18n.t('fitting.window.similar'),
      key: 'similar',
      children:
        byGroup.size > 1
          ? [...byGroup].map(([group, entries]) => ({
              label: group || i18n.t('fitting.window.similarOther'),
              key: `similar-group:${group}`,
              children: entries.map(menuTypeOption),
            }))
          : similar.value.map(menuTypeOption),
    });
  }
  options.push({ label: i18n.t('fitting.window.unfit'), key: 'unfit' });
  if (mode.value === 'mobile' && menuSameType.value) {
    options.push({ label: i18n.t('fitting.window.chooseCharge'), key: 'charge:pick' });
  }
  return options;
});

const applyTypeToSelection = async (typeID: number) => {
  const entries = menuSelectedEntries.value;
  if (entries.length === 0) {
    return;
  }
  const dogma = await getTypeDogma(typeID);
  const attributes = new Map(
    (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
  );
  let candidate = fit.value;
  for (const entry of entries) {
    candidate = setModule(candidate, entry.slot.kind, entry.slot.index, typeID, entry.item.state);
    if (entry.item.charge?.type_id) {
      const chargeType = await getType(entry.item.charge.type_id).catch(() => undefined);
      const chargeDogma = await getTypeDogma(entry.item.charge.type_id).catch(() => undefined);
      const size = chargeDogma?.dogmaAttributes.find((entry) => entry.attributeID === 128)?.value;
      if (chargeType && chargeFits({ attributes }, { groupID: chargeType.groupID, size })) {
        candidate = setCharge(
          candidate,
          entry.slot.kind,
          entry.slot.index,
          entry.item.charge.type_id,
        );
      }
    }
  }
  const blocked = await validateCandidate(candidate);
  if (blocked) {
    flash(violationText(blocked));
    return;
  }
  updateFit(() => candidate, 'variant');
};

const onMenuSelect = async (key: string) => {
  menu.show = false;
  if (key.startsWith('state:')) {
    applyStateToSlots(selected.value, key.slice(6) as State);
  } else if (key === 'charge:remove') {
    const keys = new Set(selected.value.map(slotKeyOf));
    updateFit(
      (current) => ({
        ...current,
        items: current.items.map((item) => {
          const key = `${item.slot.type}-${'index' in item.slot ? item.slot.index : ''}`;
          return keys.has(key) ? { ...item, charge: undefined } : item;
        }),
      }),
      'remove charge',
    );
  } else if (key === 'charge:pick') {
    openBrowser('charges');
  } else if (key === 'unfit') {
    updateFit(
      (current) =>
        selected.value.reduce((next, slot) => clearSlot(next, slot.kind, slot.index), current),
      'unfit module',
    );
    selected.value = [];
  } else if (key.startsWith('variant:')) {
    await applyTypeToSelection(Number(key.slice('variant:'.length)));
  }
};

/* ---------- 历史记录的名称 ---------- */
/** 历史里存的是固定的英文动作名，显示时翻译；手动快照是用户起的名字，原样显示 */
const historyLabel = (entry: { label: string; snapshot?: boolean }): string => {
  const key = `fitting.historyLabels.${entry.label.replace(/ (\w)/g, (_, letter: string) => letter.toUpperCase())}`;
  return !entry.snapshot && i18n.te(key) ? i18n.t(key) : entry.label;
};

/* ---------- 校验提示 ---------- */
const violationText = (violation: Violation): string => {
  const rule = violation.rule;
  const key = `fitting.editor.rules.${rule.type}`;
  return i18n.te(key) ? i18n.t(key) : rule.type;
};

const groupedViolations = computed(() => {
  const map = new Map<string, { key: string; label: string; count: number; details: string[] }>();
  for (const violation of violations.value) {
    const rule = violation.rule as {
      type: string;
      resource?: string;
      type_id?: number;
      required?: number;
      level?: number;
    };
    const key =
      rule.type === 'resource'
        ? `resource:${rule.resource}`
        : rule.type === 'skill'
          ? `skill:${rule.type_id}`
          : rule.type;
    const group = map.get(key) ?? {
      key,
      label:
        rule.type === 'resource' && rule.resource
          ? `${violationText(violation)}: ${i18n.t(`fitting.editor.resources.${rule.resource}`)}`
          : violationText(violation),
      count: 0,
      details: [],
    };
    group.count += 1;
    if (violation.typeID !== undefined) {
      const charge =
        violation.chargeTypeID !== undefined ? ` · ${typeName(violation.chargeTypeID)}` : '';
      group.details.push(`${typeName(violation.typeID)}${charge}`);
    }
    if (rule.type === 'skill' && rule.type_id) {
      group.details.push(`${typeName(rule.type_id)} L${rule.level ?? 0}/${rule.required ?? 0}`);
    }
    map.set(key, group);
  }
  return [...map.values()];
});

/* ---------- 保存 / 载入 / 导出 / 导入 ---------- */
const savedFits = computed(() =>
  fittingStore.sorted.map((entry) => ({
    id: entry.id,
    name: entry.name,
    shipTypeID: entry.fit?.ship?.type_id,
  })),
);

const saveFit = () => {
  if (!hasShip.value) {
    flash(i18n.t('fitting.window.emptyShipTitle'));
    return;
  }
  const record = fittingStore.save(fitName.value, fit.value, activeId.value);
  activeId.value = record.id;
  if (activeTab.value) {
    activeTab.value.savedId = record.id;
  }
  persistTabs();
  flash(i18n.t('fitting.window.saved'));
};

const loadSaved = (id: string) => {
  closeBay();
  const loaded = fittingStore.load(id);
  if (!loaded) {
    return;
  }
  const existing = tabs.value.find((tab) => tab.savedId === id);
  if (existing) {
    activateTab(existing.id);
  } else {
    newTab({
      fit: loaded,
      name: fittingStore.saved.find((entry) => entry.id === id)?.name,
      savedId: id,
    });
  }
  if (mode.value !== 'desktop') {
    showBrowser.value = false;
  }
};

const removeSaved = () => {
  if (activeId.value) {
    fittingStore.remove(activeId.value);
    activeId.value = undefined;
    if (activeTab.value) {
      activeTab.value.savedId = undefined;
    }
    persistTabs();
  }
};

const exportFormat = ref<'eft' | 'dna' | 'xml' | 'esf' | 'esf-link' | 'esi'>('eft');
const exportText = ref('');
const exportBusy = ref(false);

const generateExport = async () => {
  if (!activeTab.value) {
    return;
  }
  exportBusy.value = true;
  try {
    if (exportFormat.value === 'eft') {
      exportText.value = toEft(fit.value, fitName.value, englishName);
    } else if (exportFormat.value === 'dna') {
      exportText.value = buildDna(fit.value);
    } else if (exportFormat.value === 'xml') {
      exportText.value = buildFittingXml(fit.value, fitName.value || 'Fitting', typeName);
    } else {
      exportText.value = await getEngineClient().exportFit(fit.value, exportFormat.value);
    }
  } catch (err) {
    flash(err instanceof Error ? err.message : String(err));
    exportText.value = '';
  } finally {
    exportBusy.value = false;
  }
};

const openExport = () => {
  showExport.value = true;
  void generateExport();
};

const exportFormats = computed(() => [
  { value: 'eft', label: 'EFT' },
  { value: 'dna', label: 'DNA' },
  { value: 'xml', label: 'XML' },
  { value: 'esf', label: 'ESF' },
  { value: 'esf-link', label: i18n.t('fitting.editor.exportFormat.esfLink') },
  { value: 'esi', label: 'ESI JSON' },
]);

watch(exportFormat, () => {
  if (showExport.value) {
    void generateExport();
  }
});

const copyExport = async () => {
  try {
    await navigator.clipboard.writeText(exportText.value);
    flash(i18n.t('fitting.editor.exported'));
  } catch (err) {
    flash(err instanceof Error ? err.message : String(err));
  }
};

const downloadExport = () => {
  const extensions = {
    eft: 'eft',
    dna: 'dna',
    xml: 'xml',
    esf: 'esf',
    'esf-link': 'txt',
    esi: 'json',
  };
  const blob = new Blob([exportText.value], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fitName.value || 'fitting'}.${extensions[exportFormat.value]}`;
  link.click();
  URL.revokeObjectURL(url);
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

/** 物品详情页“装配”按钮：/fitting?ship=<typeID> 选中该舰船（空标签页复用，否则开新标签页） */
const shipFromQuery = async () => {
  const id = Number(new URLSearchParams(window.location.search).get('ship'));
  if (!Number.isInteger(id) || id <= 0) {
    return;
  }
  await onShip(id);
  const query = { ...route.query };
  delete query.ship;
  await router.replace({ query, hash: route.hash });
};

const importFromQuery = async () => {
  const raw = new URLSearchParams(window.location.search).get('fit');
  if (!raw) {
    return;
  }
  const link = extractEsfLink(raw) ?? raw.replace(/^esf1:/i, '');
  try {
    const imported = await getEngineClient().importEft('esf', link, { ...skillStore.skills });
    if (!applyImported(imported)) {
      // 标签页开满：保留链接，关掉一个后刷新即可导入
      return;
    }
    flash(i18n.t('fitting.window.imported', { format: 'ESF' }));
    // 导入一次后从地址栏去掉，刷新不会重复导入
    const query = { ...route.query };
    delete query.fit;
    await router.replace({ query, hash: route.hash });
  } catch (err) {
    flash(err instanceof Error ? err.message : String(err));
  }
};

const importFormatOptions = computed(() => [
  { value: 'auto', label: i18n.t('fitting.editor.importFormat.auto') },
  { value: 'eft', label: i18n.t('fitting.editor.importFormat.eft') },
  { value: 'dna', label: i18n.t('fitting.editor.importFormat.dna') },
  { value: 'xml', label: 'XML' },
  { value: 'esi', label: i18n.t('fitting.editor.importFormat.esi') },
  { value: 'esf', label: i18n.t('fitting.editor.importFormat.esf') },
]);

const importPlaceholder = computed(() =>
  importFormat.value === 'esi'
    ? '{"name":"…","ship_type_id":587,"items":[…]}'
    : importFormat.value === 'dna'
      ? i18n.t('fitting.window.importDnaHint')
      : i18n.t('fitting.window.importHint'),
);

/** 导入永远不覆盖已有装配：当前标签页非空就开新标签页；开满时返回 false */
const applyImported = (imported: EsfFit, name?: string): boolean => {
  closeBay();
  const { fit: next, launched } = normalizeBays(imported);
  if (newFitTarget(tabs.value.length, activeTab.value && fit.value) !== 'reuse') {
    return Boolean(
      newTab({
        fit: next,
        name,
        history: [{ fit: clone(next), label: 'import', at: Date.now() }],
        activeFighters: launched,
      }),
    );
  }
  fit.value = next;
  history.record(next, 'import');
  if (name) {
    fitName.value = name;
  }
  activeId.value = undefined;
  conditions.activeDrones.value = {};
  conditions.activeFighters.value = launched;
  selected.value = [];
  slotFilter.value = undefined;
  persist();
  void recalculate();
  return true;
};

const buildXmlFit = async (text: string): Promise<EsfFit> => {
  const parsed = parseFittingXml(text)[0];
  if (!parsed) {
    throw new Error(i18n.t('fitting.errors.xmlEmpty'));
  }
  const shipID = await findTypeByExactName(parsed.ship);
  if (!shipID) {
    throw new Error(i18n.t('fitting.errors.unknownShip', { name: parsed.ship }));
  }
  const items: EsfFit['items'] = [];
  for (const entry of xmlSlots(parsed).items) {
    const typeID = await findTypeByExactName(entry.typeName);
    if (!typeID) {
      continue;
    }
    const slot = entry.kind
      ? { type: entry.kind, index: entry.index ?? 0 }
      : entry.special === 'drone'
        ? { type: 'drone_bay' as const }
        : entry.special === 'fighter'
          ? { type: 'fighter_bay' as const }
          : { type: 'cargo' as const };
    items.push({
      type_id: typeID,
      slot,
      state: 'active',
      quantity: entry.quantity,
    } as EsfFit['items'][number]);
  }
  return { ship: { type_id: shipID }, name: parsed.name, items } as EsfFit;
};

const importFit = async () => {
  importError.value = undefined;
  try {
    const text = importText.value;
    const rawFormat =
      importFormat.value === 'auto'
        ? /^\s*(<\?xml|<fittings)/i.test(text)
          ? 'xml'
          : detectImportFormat(text)
        : importFormat.value;
    const format = rawFormat as 'eft' | 'dna' | 'xml' | 'esi' | 'esf';

    if (format === 'xml') {
      const imported = await buildXmlFit(text);
      if (!applyImported(imported, imported.name)) {
        importError.value = i18n.t('fitting.window.maxTabs');
        return;
      }
      showImport.value = false;
      importText.value = '';
      flash(i18n.t('fitting.window.imported', { format: 'XML' }));
      return;
    }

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
    } else if (format === 'eft') {
      payload = normalizeEft(text);
    }

    const parsed = format === 'eft' ? parseEft(text) : undefined;
    const imported = await getEngineClient().importEft(format, payload as string, {
      ...skillStore.skills,
    });
    const importedName =
      parsed?.fitName ??
      (typeof imported === 'object' && 'name' in imported && typeof imported.name === 'string'
        ? imported.name
        : undefined);
    if (!applyImported(imported, importedName)) {
      importError.value = i18n.t('fitting.window.maxTabs');
      return;
    }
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
    if (!applyImported(imported, fitting.name)) {
      esiError.value = i18n.t('fitting.window.maxTabs');
      return;
    }
    showImport.value = false;
  } catch (err) {
    esiError.value = err instanceof Error ? err.message : String(err);
  }
};

/* ---------- 联动 ---------- */
watch(
  () => fit.value.ship.type_id,
  async (typeID) => {
    if (typeID <= 0) {
      shipDogma.value = undefined;
      shipCapacity.value = 0;
      return;
    }
    shipDogma.value = undefined;
    const [dogma, shipType] = await Promise.all([getTypeDogma(typeID), getType(typeID)]);
    if (fit.value.ship.type_id !== typeID) {
      return;
    }
    shipDogma.value = dogma;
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
        const [type, dogma] = await Promise.all([
          getType(item.type_id),
          getTypeDogma(item.type_id),
        ]);
        moduleAmmo.set(item.type_id, {
          capacity: type?.capacity ?? 0,
          // chargeGroup1：能装弹药的装备才有
          takesCharges: [604, 605, 606, 609, 610].some((id) => attrOf(dogma, id) > 0),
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
    conditions.activeDrones.value,
    conditions.activeFighters.value,
    conditions.boosterSideEffectIDs.value,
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

// 装备索引晚于第一次计算加载完时，补算一次（排除无效的深渊装备）
watch(abyssalTypes, () => void recalculate());

watch(lang, () => {
  nameTick.value++;
});

onMounted(async () => {
  updateMode();
  queries = ['(min-width: 1100px)', '(min-width: 768px)'].map((query) => window.matchMedia(query));
  queries.forEach((query) => query.addEventListener('change', updateMode));

  restoreTabs();
  window.addEventListener('pagehide', flushTabs);
  try {
    const savedView = localStorage.getItem('fitting-view-mode');
    if (savedView === 'list' || savedView === 'ring') {
      viewMode.value = savedView;
    }
  } catch {
    // 忽略存储错误
  }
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
  await shipFromQuery();
});

onBeforeUnmount(() => {
  queries.forEach((query) => query.removeEventListener('change', updateMode));
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('pagehide', flushTabs);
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

.fw-tabs {
  display: flex;
  align-items: stretch;
  gap: 2px;
  padding: 0 var(--s6);
  overflow-x: auto;
  border-bottom: 1px solid var(--line);
  background: var(--panel-sub);
}

.fw-tab-item {
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 220px;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-bottom: 0;
  color: var(--muted);
  font-size: var(--t-sm);
  cursor: pointer;
  white-space: nowrap;
}

.fw-tab-item.is-active {
  border-color: var(--line-strong);
  background: var(--panel);
  color: var(--text);
}

.fw-tab-name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.fw-tab-close {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--t-base);
  cursor: pointer;
}

.fw-tab-close:hover {
  color: var(--danger);
}

.fw-tab-add {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--t-xl);
  padding: 0 10px;
  cursor: pointer;
}

.fw-tab-add:hover {
  color: var(--accent);
}

.fw-empty-tabs {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 420px;
  margin: var(--s6);
  border: 1px dashed var(--line);
  background: var(--panel-inset);
  color: var(--muted);
}

.fw-empty-tabs b {
  color: var(--text);
  font-size: var(--t-lg);
}

.fw-logo {
  color: var(--text-soft);
  font-size: var(--t-xl);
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

.fw-history-card.is-snapshot {
  border-color: var(--ok);
  transform: rotate(45deg);
}

.fw-history-snapshot {
  margin-left: 6px;
  padding: 1px 6px;
  border: 1px solid var(--line-strong);
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: var(--t-xs);
  cursor: pointer;
}

.fw-history-snapshot:hover {
  color: var(--ok);
  border-color: var(--ok);
}

.fw-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s4);
}

.fw-head-conditions {
  display: flex;
  align-items: center;
  gap: var(--s4);
  margin-left: auto;
}

.fw-head-condition {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
  font-size: var(--t-xs);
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
  cursor: help;
}

.fw-ship-info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-width: 380px;
  font-size: var(--t-sm);
  color: var(--text-soft);
}

.fw-ship-info b {
  color: var(--text);
  font-size: var(--t-md);
}

.fw-ship-info p {
  margin: 0;
  line-height: 1.5;
}

.fw-ship-info h4 {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: var(--t-xs);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.fw-ship-bonus {
  display: flex;
  gap: 6px;
  line-height: 1.45;
}

.fw-ship-bonus-title {
  flex: 0 0 auto;
  color: var(--accent);
}

.fw-ship-bonus-value {
  flex: 0 0 auto;
  color: var(--text);
}

.fw-ship-bonus-text {
  flex: 1 1 auto;
}

.fw-empty-ship {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 360px;
  margin: 0 auto;
  color: var(--muted);
  border: 1px dashed var(--line);
  background: var(--panel-inset);
}

.fw-empty-ship b {
  color: var(--text);
  font-size: var(--t-lg);
  font-weight: 500;
}

.fw-view-toggle {
  padding: 3px 10px;
  border: 1px solid var(--line-strong);
  background: var(--button-bg);
  color: var(--text-soft);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}

.fw-view-toggle:hover {
  border-color: var(--accent);
  color: var(--accent);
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
  gap: 6px;
  min-width: 220px;
}

.fw-violation-group {
  font-size: var(--t-sm);
}

.fw-violation-title {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--danger);
}

.fw-violation-group details {
  color: var(--muted);
  font-size: var(--t-xs);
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
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  margin-right: auto;
  color: var(--text-soft);
  font-size: var(--t-md);
}

.fw-bay-wrap {
  position: relative;
}

.fw-bay {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 1px 2px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.fw-bay:hover {
  color: var(--accent);
}

.fw-bay-popover {
  position: absolute;
  left: calc(100% + 10px);
  bottom: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  width: 380px;
  max-width: min(380px, calc(100vw - 24px));
  max-height: 62vh;
  padding: 8px;
  border: 1px solid var(--line-strong);
  background: var(--panel);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
}

.fw-bay-popover-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 6px;
  font-size: var(--t-md);
}

.fw-bay-popover-close {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--t-xl);
  cursor: pointer;
}

.fw-bay-popover-close:hover {
  color: var(--danger);
}

@media (max-width: 700px) {
  .fw-bay-popover {
    left: 0;
    bottom: calc(100% + 8px);
  }
}

.fw-bay-icon {
  width: 18px;
  color: var(--muted);
  text-align: center;
}

.fw-price {
  padding: 2px 8px;
  border: 1px solid var(--line-strong);
  background: var(--panel-inset);
  color: var(--fw-amber);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}

.fw-price-pop {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 440px;
  max-width: 86vw;
  max-height: 360px;
  overflow-y: auto;
}

.fw-price-head {
  display: flex;
  justify-content: space-between;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--line);
}

.fw-price-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 40px 170px;
  gap: 6px;
  font-size: var(--t-sm);
}

.fw-price-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fw-price-note {
  color: var(--muted);
  font-size: var(--t-sm);
}

.fw-price-loading {
  color: var(--muted);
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
