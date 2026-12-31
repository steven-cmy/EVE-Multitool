<template>
  <section class="fw" :class="`mode-${mode}`">
    <header class="fw-title">
      <span class="fw-logo" aria-hidden="true">◈</span>
      <span class="fw-tab is-active">{{ i18n.t('fitting.title') }}</span>
      <div v-if="tabs.length > 0" class="fw-tabs">
        <div
          v-for="tab in tabs"
          :key="tab.id"
          class="fw-tab-item"
          :class="{ 'is-active': tab.id === activeTabId }"
          @click="activateTab(tab.id)"
        >
          <span
            v-if="unsavedTabs.has(tab.id)"
            class="fw-tab-unsaved"
            role="img"
            v-tip="i18n.t('fitting.character.unsaved')"
            :aria-label="i18n.t('fitting.character.unsaved')"
            >●</span
          >
          <span class="fw-tab-name">{{ tab.name || i18n.t('fitting.window.newFit') }}</span>
          <button
            type="button"
            class="fw-tab-close"
            :aria-label="i18n.t('fitting.window.closeTab')"
            @click.stop="requestCloseTab(tab.id)"
          >
            ×
          </button>
        </div>
        <button
          type="button"
          class="fw-tab-add"
          v-tip="i18n.t('fitting.window.newTab')"
          @click="newTab()"
        >
          +
        </button>
      </div>
      <span class="fw-spacer"></span>
      <button
        type="button"
        class="fw-btn is-icon"
        :disabled="!history.canUndo.value"
        v-tip="i18n.t('fitting.window.undo')"
        @click="undoFit"
      >
        ↶
      </button>
      <button
        type="button"
        class="fw-btn is-icon"
        :disabled="!history.canRedo.value"
        v-tip="i18n.t('fitting.window.redo')"
        @click="redoFit"
      >
        ↷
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

    <div v-if="esiNotice && !showSaveAs" class="fw-banner is-error fw-esi-notice" role="alert">
      <span>{{ esiNotice }}</span>
      <button
        type="button"
        class="fw-tab-close"
        :aria-label="i18n.t('fitting.character.dismiss')"
        @click="esiNotice = undefined"
      >
        ×
      </button>
    </div>

    <div v-if="activeTab" class="fw-body">
      <!-- 左栏：舰船和装配 / 装备 / 弹药 -->
      <aside v-if="mode === 'desktop'" class="fw-left">
        <ModuleBrowser
          :saved-fits="savedFits"
          :game-ship-types="esiShipTypes"
          :stay-on-hulls="activeTab.esi !== undefined"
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
          @set-slot-filter="(kind) => (slotFilter = kind)"
        >
          <template #fits="{ query }">
            <EsiFitList
              v-bind="esiListProps"
              :query="query"
              @open="openEsi"
              @remove="removeEsi"
              @refresh="loadList"
            />
          </template>
        </ModuleBrowser>
        <div class="fw-actions">
          <button type="button" class="fw-btn" @click="showImport = true">
            {{ i18n.t('fitting.window.import') }}
          </button>
          <button type="button" class="fw-btn is-save" :disabled="busy" @click="save">
            {{ i18n.t('fitting.editor.save') }}
          </button>
          <button type="button" class="fw-btn" :disabled="busy" @click="openSaveAs">
            {{ i18n.t('fitting.character.saveAs') }}
          </button>
          <button type="button" class="fw-btn" @click="openExport">
            {{ i18n.t('fitting.editor.export') }}
          </button>
          <button
            type="button"
            class="fw-btn"
            :disabled="busy || !canRemove"
            @click="removeCurrent"
          >
            {{ i18n.t('fitting.editor.delete') }}
          </button>
        </div>
      </aside>

      <!-- 中栏：装配名、校验、圆环槽位、资源 -->
      <main class="fw-center">
        <div class="fw-head" :class="{ 'is-ring': viewMode === 'ring' && mode !== 'mobile' }">
          <div class="fw-ident">
            <div class="fw-ident-line">
              <input
                v-model="fitName"
                class="fw-name"
                :placeholder="i18n.t('fitting.editor.name')"
                @input="persist"
              />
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
                    <div
                      v-for="(bonus, index) in shipInfo.bonuses"
                      :key="index"
                      class="fw-ship-bonus"
                    >
                      <span v-if="bonus.title" class="fw-ship-bonus-title">{{ bonus.title }}</span>
                      <span v-if="bonus.value" class="fw-ship-bonus-value num">{{
                        bonus.value
                      }}</span>
                      <EveHtml v-if="bonus.text" :text="bonus.text" class="fw-ship-bonus-text" />
                    </div>
                  </template>
                </div>
              </n-popover>
            </div>
            <n-popover v-if="violations.length > 0" trigger="click" placement="bottom-start">
              <template #trigger>
                <button
                  type="button"
                  class="fw-violations"
                  :aria-label="i18n.t('fitting.editor.violations')"
                >
                  <span v-if="otherViolations > 0" class="fw-warn is-other">
                    <img class="fw-violations-art" :src="clientArtUrl('warninggroup')" alt="" />{{
                      otherViolations
                    }}
                  </span>
                  <span v-if="skillViolations > 0" class="fw-warn is-skill">
                    <img class="fw-violations-art" :src="clientArtUrl('warningskills')" alt="" />{{
                      skillViolations
                    }}
                  </span>
                </button>
              </template>
              <div class="fw-violation-list">
                <div v-for="group in groupedViolations" :key="group.key" class="fw-violation-group">
                  <div class="fw-violation-title">
                    <span>{{ group.label }}</span>
                    <b v-if="group.count > 1" class="num">×{{ group.count }}</b>
                  </div>
                  <details v-if="group.lines.length > 0">
                    <summary>{{ i18n.t('fitting.editor.detail') }}</summary>
                    <div
                      v-for="(line, index) in group.lines"
                      :key="index"
                      class="fw-violation-line"
                    >
                      <b v-if="line.title">{{ line.title }}</b>
                      <div v-for="item in line.items" :key="item">{{ item }}</div>
                    </div>
                  </details>
                </div>
              </div>
            </n-popover>
          </div>
          <span class="fw-spacer"></span>
          <span v-if="notice" class="fw-notice" role="status">{{ notice }}</span>
          <span v-if="removedNotice" class="fw-notice" role="status">
            {{ removedNotice }}
            <button type="button" class="fw-notice-undo" @click="undoRemoved">
              {{ i18n.t('fitting.window.drag.undo') }}
            </button>
          </span>
          <div v-if="hasShip && Object.keys(tempSkills).length > 0" class="fw-tools">
            <button type="button" class="fw-btn is-temp-skills" @click="openSkills()">
              {{ i18n.t('fitting.skillImpact.chip', { count: Object.keys(tempSkills).length }) }}
            </button>
          </div>
          <div v-if="hasShip && !isStructure" class="fw-tools">
            <button type="button" class="fw-btn" @click="showGraph = true">
              {{ i18n.t('fitting.graph.title') }}
            </button>
            <button type="button" class="fw-btn" @click="showHeat = true">
              {{ i18n.t('fitting.heat.title') }}
            </button>
          </div>
          <!-- 游戏里圆环左侧的两个方钮：圆环 / 列表 -->
          <div v-if="hasShip && mode !== 'mobile'" class="fw-views">
            <button
              v-for="view in VIEWS"
              :key="view.mode"
              type="button"
              class="fw-view"
              :class="{ 'is-active': viewMode === view.mode }"
              v-tip="i18n.t(view.label)"
              :aria-label="i18n.t(view.label)"
              :aria-pressed="viewMode === view.mode"
              @click="viewMode === view.mode || toggleViewMode()"
            >
              <img :src="clientArtUrl(view.art)" alt="" />
            </button>
          </div>
        </div>

        <div v-if="engineStatus === 'error'" class="fw-banner is-error">
          {{ engineError }}
          <n-button text size="small" @click="loadEngine">{{ i18n.t('fitting.retry') }}</n-button>
        </div>
        <div v-else-if="calcError" class="fw-banner is-error">{{ calcError }}</div>

        <SlotRing
          v-if="mode !== 'mobile' && hasShip && viewMode === 'ring'"
          data-fit-area
          :fit="displayFit"
          :counts="counts"
          :over="extraSlots"
          :over-label="i18n.t('fitting.window.noSuchSlot')"
          :names="names"
          :ship-name="typeName(fit.ship.type_id)"
          :empty-labels="emptyLabels"
          :target="targetSlot"
          :state-titles="stateLabels"
          :gauges="gauges"
          :hardpoints="hardpoints"
          :preview="gaugePreview"
          :ghost="previewSlot"
          :blocked="previewBlocked"
          :menu-open="menu.show"
          :modes="shipModes"
          :subsystem-slots="subsystemSlots"
          :ammo="ammo"
          :invalid="invalidSlots"
          :invalid-label="i18n.t('fitting.window.invalidAbyssal')"
          :heat-loss="heatLoss"
          @mode="onSelectMode"
          @activate="onSlotActivate"
          @power="onSlotPower"
          @unload="onSlotUnload"
          @unfit-slot="(kind, index) => onListRemove([{ kind, index }])"
          @rack-filter="onRackFilter"
          @rack-menu="onMenuRack"
          @menu="onMenuSlot"
          :core="core"
          @core="toggleCore"
          @drop="(kind, index, payload) => dropCore(payload) || onSlotDrop(kind, index, payload)"
          @drop-ring="(payload) => dropCore(payload) || onLooseDrop(payload)"
          @unfit="onUnfitDrop"
        />
        <FitListView
          v-else-if="mode !== 'mobile' && hasShip"
          data-fit-area
          :fit="displayFit"
          :counts="counts"
          :over="extraSlots"
          :over-label="i18n.t('fitting.window.noSuchSlot')"
          :names="names"
          :titles="rackTitles"
          :empty-labels="emptyLabels"
          :state-labels="stateLabels"
          :invalid="invalidSlots"
          :invalid-label="i18n.t('fitting.window.invalidAbyssal')"
          :modules="stats?.modules"
          :heat-loss="heatLoss"
          @state="onListState"
          @remove="onListRemove"
          @browse="onListBrowse"
          @menu="onMenuSlot"
          @drop="(kind, index, payload) => dropCore(payload) || onListDrop(kind, index, payload)"
        />
        <StructureCoreRow
          v-if="mode !== 'mobile' && viewMode === 'list' && core"
          data-fit-area
          :core="core"
          @toggle="toggleCore"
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
            <div
              v-for="chip in bayChips"
              :key="chip.key"
              class="fw-bay-wrap"
              :class="{ 'is-drop': bayOver === chip.key }"
              :data-bay="chip.key"
            >
              <button type="button" class="fw-bay" @click="toggleBay(chip.key)">
                <img
                  class="fw-bay-art"
                  :class="{ 'is-flat': FLAT_ART.has(chip.art) }"
                  :src="clientArtUrl(chip.art)"
                  :alt="chip.label"
                  v-tip="chip.label"
                />
                <span class="fw-bay-value num">
                  <span v-for="(line, index) in chip.value.split('/')" :key="index"
                    >{{ index > 0 ? '/ ' : '' }}{{ line.trim() }}</span
                  >
                </span>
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
                  :structure="isStructure"
                  :only="chip.key"
                  :draggable="mode !== 'mobile'"
                  @grab="startBayDrag"
                  :mutation-options="(key: string) => mutationOptions(droneTargets(key))"
                  @action="onDockAction"
                  @mutation="
                    (key: string, option: string) => onMutationSelect(droneTargets(key), option)
                  "
                />
              </div>
            </div>
          </div>
          <div class="fw-resource-column">
            <div
              v-for="res in sideResources"
              :key="res.key"
              class="fw-resource"
              :class="{ 'is-over': res.over }"
            >
              <span class="fw-resource-label">{{ res.label }}</span>
              <span class="fw-resource-value num"
                ><span v-if="res.delta" class="fw-resource-delta" :class="`is-${res.tone}`">{{
                  res.delta
                }}</span
                ><b class="fw-resource-left" :class="res.tone && `is-${res.tone}`">{{ res.left }}</b
                >/{{ res.total }}</span
              >
            </div>
          </div>
        </div>

        <SlotList
          v-if="mode === 'mobile' && hasShip"
          :fit="displayFit"
          :counts="counts"
          :over="extraSlots"
          :over-label="i18n.t('fitting.window.noSuchSlot')"
          :names="names"
          :titles="rackTitles"
          :empty-labels="emptyLabels"
          :state-labels="stateLabels"
          :invalid="invalidSlots"
          :invalid-label="i18n.t('fitting.window.invalidAbyssal')"
          :heat-loss="heatLoss"
          @select="onSelectRow"
        />
        <StructureCoreRow v-if="mode === 'mobile' && core" :core="core" @toggle="toggleCore" />

        <div v-if="mode !== 'desktop'" class="fw-actions is-row">
          <button type="button" class="fw-btn is-primary" @click="openBrowser('modules')">
            {{ i18n.t('fitting.window.addModule') }}
          </button>
          <button type="button" class="fw-btn" @click="showImport = true">
            {{ i18n.t('fitting.window.import') }}
          </button>
          <button type="button" class="fw-btn is-save" :disabled="busy" @click="save">
            {{ i18n.t('fitting.editor.save') }}
          </button>
          <button type="button" class="fw-btn" :disabled="busy" @click="openSaveAs">
            {{ i18n.t('fitting.character.saveAs') }}
          </button>
          <button type="button" class="fw-btn" @click="openExport">
            {{ i18n.t('fitting.editor.export') }}
          </button>
        </div>
        <HistoryStrip
          v-if="activeTab"
          :entries="history.entries.value"
          :index="history.index.value"
          :can-undo="history.canUndo.value"
          :can-redo="history.canRedo.value"
          :tip-of="historyTip"
          @open="showHistory = true"
          @undo="undoFit"
          @redo="redoFit"
          @jump="jumpHistory"
          @snapshot="openSnapshot"
          @unsnapshot="removeSnapshot"
        />
      </main>

      <!-- 右栏：属性面板 -->
      <aside class="fw-right">
        <div class="fw-right-scroll">
          <StatsPanel
            v-if="stats"
            :stats="stats"
            :preview="previewStats"
            :conditions="conditions"
            :show-reactive="hasReactiveArmor"
            :core="core"
          />
          <div v-else class="fw-banner">
            {{
              engineStatus === 'ready'
                ? i18n.t('fitting.loading')
                : i18n.t('fitting.window.waitEngine')
            }}
          </div>
          <BoostPanel
            v-if="hasShip && !isStructure"
            :boosts="scenario.boosts ?? []"
            :sources="boosterSources"
            :type-name="typeName"
            :newer-fit="newerFit"
            @update="(boosts) => updateScenario({ boosts }, 'boosts')"
          />
          <EnvironmentPanel
            v-if="hasShip && !isStructure"
            :environment="scenario.environment ?? []"
            :type-name="typeName"
            @update="(environment) => updateScenario({ environment }, 'environment')"
          />
          <FittingSettings />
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
              <!-- 游戏的估价图标：敞口容器里三个小方块 -->
              <svg class="fw-price-icon" viewBox="0 0 20 18" aria-hidden="true">
                <path class="fw-price-box" d="M1 2 4 4V16H16V4L19 2" />
                <path d="M8 5h4v4H8zM5.6 10h4v4h-4zM10.4 10h4v4h-4z" />
              </svg>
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
            <n-button
              v-if="canAppraise"
              size="tiny"
              :disabled="priceRows.length === 0"
              @click="openPriceAppraisal"
            >
              {{ i18n.t('fitting.window.openAppraisal') }}
            </n-button>
          </div>
        </n-popover>
      </aside>
    </div>

    <div v-else class="fw-empty-tabs">
      <b>{{ i18n.t('fitting.window.noTabs') }}</b>
      <span>{{ i18n.t('fitting.window.noTabsHint') }}</span>
      <button type="button" class="fw-btn is-primary" @click="newTab()">
        {{ i18n.t('fitting.window.newTab') }}
      </button>
      <EsiFitList
        class="fw-empty-fits"
        v-bind="esiListProps"
        @open="openEsi"
        @remove="removeEsi"
        @refresh="loadList"
      />
    </div>

    <!-- 突变属性编辑：桌面盖住左栏，圆环和属性面板都看得到；平板 / 手机贴在底部 -->
    <MutationEditor
      v-if="mutationEditor"
      class="fw-mutation"
      v-bind="mutationEditor"
      :rows="mutationRows"
      @change="setRoll"
      @reset="resetRolls"
      @random="randomRolls"
      @undo="undoRolls"
      @copy="copyEdited"
      @revert="revertEdited"
      @close="closeEditor"
    />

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
          :game-ship-types="esiShipTypes"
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
          @set-slot-filter="(kind) => (slotFilter = kind)"
        >
          <template #fits="{ query }">
            <EsiFitList
              v-bind="esiListProps"
              :query="query"
              @open="openEsi"
              @remove="removeEsi"
              @refresh="loadList"
            />
          </template>
        </ModuleBrowser>
      </n-drawer-content>
    </n-drawer>

    <n-dropdown
      trigger="manual"
      placement="bottom-start"
      :show="menu.show"
      :x="menu.x"
      :y="menu.y"
      :options="menuOptions"
      :menu-props="menuProps"
      scrollable
      @select="onMenuSelect"
      @clickoutside="menu.show = false"
    />

    <!-- DPS 模拟 -->
    <n-modal
      v-model:show="showGraph"
      preset="card"
      :title="`${i18n.t('fitting.graph.title')} · ${fitName}`"
      class="fw-modal is-wide"
    >
      <DamageGraph
        :settings="graph"
        :attacker="attacker"
        :target-profiles="targetProfiles"
        :sources="fitSources"
        :type-name="typeName"
        :error="graphError"
        :own-fit="{ key: 'own', name: fitName, shipTypeID: fit.ship.type_id, fit }"
        @update="updateGraph"
      />
    </n-modal>

    <!-- 影响一件装备的技能，可以临时改等级 -->
    <n-modal
      v-model:show="showSkills"
      preset="card"
      :title="
        skillItem
          ? `${i18n.t('fitting.skillImpact.title')} · ${typeName(skillItem.type_id)}`
          : i18n.t('fitting.skillImpact.changed')
      "
      class="fw-modal is-heat"
    >
      <SkillImpact
        :has-item="Boolean(skillItem)"
        :skills="affecting"
        :error="skillsError"
        :base="skillStore.skills"
        :overrides="tempSkills"
        :type-name="typeName"
        @level="setTempSkill"
        @reset="resetTempSkills"
      />
    </n-modal>

    <!-- 按超载热量优化槽位顺序 -->
    <n-modal
      v-model:show="showHeat"
      preset="card"
      :title="`${i18n.t('fitting.heat.title')} · ${fitName}`"
      class="fw-modal is-heat"
    >
      <HeatOrder
        :racks="heatRacks"
        :loading="heatLoading"
        :error="heatError"
        :titles="rackTitles"
        :type-name="typeName"
        @place="placeHeat"
        @reset="resetHeat"
        @apply="applyHeatOrder"
      />
    </n-modal>

    <!-- 导出 -->
    <n-modal
      v-model:show="showExport"
      preset="card"
      :title="i18n.t('fitting.editor.export')"
      class="fw-modal"
    >
      <div class="fw-import">
        <n-select v-model:value="exportFormat" :options="exportFormats" size="small" />
        <span v-if="exportFormat === 'dna'" class="fw-export-note">{{
          i18n.t('fitting.window.dnaNoOrder')
        }}</span>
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

    <!-- 导入：EFT / DNA / XML / ESI JSON / ESF 链接 -->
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
      </div>
    </n-modal>

    <FitSaveAs
      v-model:show="showSaveAs"
      :name="fitName"
      :sections="sections"
      :link="activeTab?.esi"
      :form="saveForm"
      :mutated="mutatedCount(fit)"
      :busy="busy"
      :error="esiNotice"
      @save="saveAs"
      @open-editor="editInFull"
    />

    <n-modal
      :show="question !== undefined"
      preset="card"
      :title="question?.action"
      class="fw-modal"
      @update:show="answer(false)"
    >
      <div class="fw-import">
        <p class="fw-question">{{ question?.text }}</p>
        <div class="fw-import-actions">
          <n-button class="fw-question-ok" size="small" type="error" @click="answer(true)">{{
            question?.action
          }}</n-button>
          <n-button size="small" @click="answer(false)">{{
            i18n.t('fitting.character.cancel')
          }}</n-button>
        </div>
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
        <div
          v-for="entry in history.historyList.value"
          :key="entry.index"
          class="fw-history-row"
          :class="{
            'is-current': entry.index === history.index.value,
            'is-snapshot': entry.snapshot,
          }"
        >
          <button type="button" class="fw-history-open" @click="jumpHistory(entry.index)">
            <span class="fw-history-time">{{ new Date(entry.at).toLocaleTimeString() }}</span>
            <span class="fw-history-label">
              {{ historyLabel(entry) }}
              <small v-for="line in changeLines(entry.changes)" :key="line">{{ line }}</small>
            </span>
            <span class="fw-history-ship">{{ typeName(entry.fit.ship.type_id) }}</span>
          </button>
          <n-button
            v-if="entry.snapshot"
            size="tiny"
            quaternary
            v-tip="i18n.t('fitting.window.snapshotRemoveHint')"
            @click="removeSnapshot(entry.index)"
          >
            {{ i18n.t('fitting.window.snapshotRemove') }}
          </n-button>
        </div>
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
    <BayDragHint />
  </section>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { loadFittingIndexRows, getSearchRowMap } from '@/core/sde';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import ModuleBrowser from '@/modules/fitting/ui/ModuleBrowser.vue';
import FitDock from '@/modules/fitting/ui/FitDock.vue';
import BayDragHint from '@/modules/fitting/ui/BayDragHint.vue';
import { useBayDrag } from '@/modules/fitting/ui/useBayDrag';
import type { FitHistoryEntry } from '@/modules/fitting/ui/useFitHistory';
import HistoryStrip from '@/modules/fitting/ui/HistoryStrip.vue';
import FitListView from '@/modules/fitting/ui/FitListView.vue';
import EveHtml from '@/shared/ui/EveHtml.vue';
import SlotRing, { type SlotDropPayload } from '@/modules/fitting/ui/SlotRing.vue';
import { useFitPreview } from '@/modules/fitting/ui/useFitPreview';
import { blockingViolation } from '@/modules/fitting/domain/placement';
import { fixedNumber } from '@/modules/fitting/domain/gameFormat';
import type { Violation } from '@eveshipfit/dogma-engine';
import SlotList from '@/modules/fitting/ui/SlotList.vue';
import StatsPanel from '@/modules/fitting/ui/StatsPanel.vue';
import { clientArtUrl } from '@/modules/fitting/ui/clientArt';
import BoostPanel from '@/modules/fitting/ui/BoostPanel.vue';
import EnvironmentPanel from '@/modules/fitting/ui/EnvironmentPanel.vue';
import DamageGraph from '@/modules/fitting/ui/DamageGraph.vue';
import HeatOrder from '@/modules/fitting/ui/HeatOrder.vue';
import SkillImpact from '@/modules/fitting/ui/SkillImpact.vue';
import { useFitHeat } from '@/modules/fitting/ui/useFitHeat';
import { useDamageGraph } from '@/modules/fitting/ui/useDamageGraph';
import { useFitScenario } from '@/modules/fitting/ui/useFitScenario';
import FittingSettings from '@/modules/fitting/ui/FittingSettings.vue';
import PriceText from '@/shared/price/PriceText.vue';
import PriceBasisPicker from '@/shared/market/PriceBasisPicker.vue';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitEngine } from '@/modules/fitting/ui/useFitEngine';
import { useSkillImpact } from '@/modules/fitting/ui/useSkillImpact';
import { useFitInfo } from '@/modules/fitting/ui/useFitInfo';
import { useFitPricing } from '@/modules/fitting/ui/useFitPricing';
import { useFitTabs } from '@/modules/fitting/ui/useFitTabs';
import { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import { useFitView } from '@/modules/fitting/ui/useFitView';
import { useFitBays } from '@/modules/fitting/ui/useFitBays';
import { useFitPlace } from '@/modules/fitting/ui/useFitPlace';
import { useFitCore } from '@/modules/fitting/ui/useFitCore';
import StructureCoreRow from '@/modules/fitting/ui/StructureCoreRow.vue';
import { useFitCharges } from '@/modules/fitting/ui/useFitCharges';
import { useFitSlots } from '@/modules/fitting/ui/useFitSlots';
import { useFitSaved } from '@/modules/fitting/ui/useFitSaved';
import { useFitExport } from '@/modules/fitting/ui/useFitExport';
import { useFitModes } from '@/modules/fitting/ui/useFitModes';
import { useFitImport } from '@/modules/fitting/ui/useFitImport';
import { useFitAmmo } from '@/modules/fitting/ui/useFitAmmo';
import { useFitKeys } from '@/modules/fitting/ui/useFitKeys';
import { useFitMutation } from '@/modules/fitting/ui/useFitMutation';
import EsiFitList from '@/modules/fitting/ui/EsiFitList.vue';
import FitSaveAs from '@/modules/fitting/ui/FitSaveAs.vue';
import { useFitEsi } from '@/modules/fitting/ui/useFitEsi';
import { mutatedCount } from '@/modules/fitting/domain/esiFitting';
import MutationEditor from '@/modules/fitting/ui/MutationEditor.vue';

const {
  CURRENT_KEY,
  TABS_KEY,
  EMPTY_SHIP,
  i18n,
  skillStore,
  skills,
  tempSkills,
  setTempSkill,
  resetTempSkills,
  fittingStore,
  marketStore,
  router,
  route,
  conditions,
  lang,
  uiLang,
  fit,
  history,
  tabs,
  activeTabId,
  activeTab,
  hasShip,
  fitName,
  activeId,
  stats,
  violations,
  launchLimits,
  calcError,
  notice,
  shipDogma,
  shipCapacity,
  selected,
  primarySelected,
  targetSlot,
  selectedDogma,
  requestedTab,
  slotFilter,
  showHistory,
  showSnapshot,
  snapshotName,
  cloakTypes,
  indexByType,
  isStructureType,
  isStructure,
  abyssalTypes,
  invalidSlots,
  variants,
  similar,
  engineStatus,
  engineStage,
  engineProgress,
  engineError,
  showBrowser,
  bayPopup,
  viewMode,
  showImport,
  showExport,
  importFormat,
  importText,
  importError,
  menu,
  mode,
  bindViewport,
  unbindViewport,
  nameTick,
  setSearchRows,
  typeName,
  englishName,
  names,
  attrOf,
  drones,
  fighters,
  boosterSideEffects,
  flash,
  historyLabel,
  changeLines,
  violationText,
} = useFitBase();
const { recalculate, loadEngine, calculateFit, combatOfTarget } = useFitEngine({
  hasShip,
  stats,
  launchLimits,
  violations,
  calcError,
  engineStatus,
  drones,
  conditions,
  fighters,
  fit,
  boosterSideEffects,
  abyssalTypes,
  isStructureType,
  skillStore,
  skills,
  engineError,
  engineProgress,
  engineStage,
});
const {
  shipInfo,
  loadShipInfo,
  shipRender,
  counts,
  extraSlots,
  subsystemSlots,
  rackTitles,
  emptyLabels,
  stateLabels,
  resources,
  resourceRows,
  browserResources,
} = useFitInfo({ lang, uiLang, i18n, fit, stats, shipDogma, attrOf });
const {
  priceBasis,
  priceRows,
  priceTotal,
  priceLoading,
  loadPrice,
  copyMultibuy,
  canAppraise,
  openPriceAppraisal,
} = useFitPricing({ typeName, hasShip, fit, marketStore, flash, i18n });
const {
  closeBay,
  toggleBay,
  bayStep,
  clone,
  persistTabs,
  persist,
  flushTabs,
  activateTab,
  newTab,
  replaceTab,
  closeTab,
  restoreTabs,
} = useFitTabs({
  bayPopup,
  fit,
  history,
  activeTab,
  fitName,
  activeId,
  conditions,
  TABS_KEY,
  tabs,
  activeTabId,
  stats,
  launchLimits,
  violations,
  selected,
  slotFilter,
  flash,
  i18n,
  EMPTY_SHIP,
  CURRENT_KEY,
  recalculate,
});
const {
  toggleViewMode,
  updateFit,
  undoFit,
  redoFit,
  jumpHistory,
  openSnapshot,
  saveSnapshot,
  removeSnapshot,
  hasTextSelection,
} = useFitEdit({
  closeBay,
  persist,
  persistTabs,
  viewMode,
  fit,
  history,
  fittingStore,
  showHistory,
  snapshotName,
  i18n,
  showSnapshot,
  activeTab,
  flash,
  recalculate,
});
const { scenario, fitSources, boosterSources, newerFit, updateScenario, updateGraph } =
  useFitScenario({
    fit,
    tabs,
    activeTabId,
    fittingStore,
    indexByType,
    updateFit,
  });
const { showGraph, graph, attacker, targetProfiles, graphError } = useDamageGraph({
  fit,
  stats,
  scenario,
  skills,
  calculateFit,
  combatOfTarget,
});
const { showSkills, skillItem, affecting, skillsError, openSkills } = useSkillImpact({
  fit,
  stats,
  skillStore,
  activeTabId,
  calculateFit,
});
/** 历史条上每一步的提示：时间、动作（快照是名字），下面是具体改了什么 */
const historyTip = (entry: FitHistoryEntry): string =>
  [
    `${new Date(entry.at).toLocaleTimeString()} · ${historyLabel(entry)}`,
    ...changeLines(entry.changes),
  ].join('\n');

const { browserShip, gauges, hardpoints, weaponTypes, caps, displayFit, bays, bayChips } =
  useFitView({
    indexByType,
    fit,
    shipDogma,
    stats,
    attrOf,
    shipCapacity,
    i18n,
    isStructure,
  });
const {
  showHeat,
  heatRacks,
  heatError,
  heatLoading,
  heatLoss,
  placeHeat,
  resetHeat,
  applyHeatOrder,
} = useFitHeat({
  fit,
  stats,
  selected,
  flash,
  i18n,
  counts,
  caps,
  calculateFit,
  updateFit,
});
const {
  droneActiveCount,
  droneMaxActive,
  fighterActiveCount,
  fighterMaxActive,
  activatePod,
  onDockAction,
} = useFitBays({
  drones,
  conditions,
  launchLimits,
  fighters,
  fit,
  activeTabId,
  bayPopup,
  flash,
  i18n,
  boosterSideEffects,
  updateFit,
  persist,
  recalculate,
});
const { core, placeCore, toggleCore } = useFitCore({
  fit,
  shipDogma,
  attrOf,
  typeName,
  flash,
  i18n,
  updateFit,
});
const {
  openBrowser,
  onShip,
  isCore,
  slotKindOf,
  validateCandidate,
  violationsOf,
  moduleCandidate,
  placeModule,
  onModule,
} = useFitPlace({
  requestedTab,
  mode,
  showBrowser,
  tabs,
  activeTab,
  fit,
  selected,
  abyssalTypes,
  skills,
  hasShip,
  flash,
  i18n,
  violationText,
  bayPopup,
  typeName,
  primarySelected,
  isStructure,
  isStructureType,
  indexByType,
  core,
  placeCore,
  closeBay,
  newTab,
  updateFit,
  activatePod,
  counts,
  rackTitles,
});
const {
  chargeSpecOf,
  chargeUsers,
  applyChargeToAll,
  groupsOf,
  chargeContext,
  chargeModules,
  onCharge,
} = useFitCharges({
  fit,
  flash,
  i18n,
  primarySelected,
  selectedDogma,
  typeName,
  mode,
  showBrowser,
  updateFit,
});
const { startBayDrag, bayOver, removedNotice, undoRemoved } = useBayDrag({
  fit,
  selected,
  indexByType,
  isStructure,
  core,
  isCore,
  counts,
  rackTitles,
  typeName,
  violationText,
  flash,
  i18n,
  slotKindOf,
  moduleCandidate,
  chargeUsers,
  updateFit,
  undoFit,
  bayStep,
});
const {
  loadMutationData,
  editor: mutationEditor,
  editorRows: mutationRows,
  setRoll,
  resetRolls,
  randomRolls,
  undoRolls,
  copyEdited,
  revertEdited,
  closeEditor,
  mutationOptions,
  onMutationSelect,
  droneTargets,
  importSingle,
} = useFitMutation({
  fit,
  flash,
  i18n,
  lang,
  uiLang,
  hasShip,
  selected,
  primarySelected,
  history,
  bayPopup,
  conditions,
  activeTabId,
  indexByType,
  typeName,
  englishName,
  violationText,
  counts,
  rackTitles,
  updateFit,
  closeBay,
  persist,
  slotKindOf,
  validateCandidate,
});
const {
  onSlotActivate,
  onSlotPower,
  onSlotUnload,
  onSlotDrop,
  onListDrop,
  onListState,
  onListRemove,
  onListBrowse,
  onLooseDrop,
  onUnfitDrop,
  onMenuSlot,
  onMenuRack,
  onRackFilter,
  onSelectRow,
  menuOptions,
  onMenuSelect,
} = useFitSlots({
  openSkills,
  selected,
  targetSlot,
  weaponTypes,
  fit,
  cloakTypes,
  flash,
  i18n,
  slotFilter,
  mode,
  showBrowser,
  menu,
  variants,
  similar,
  indexByType,
  lang,
  violationText,
  caps,
  browserShip,
  typeName,
  chargeModules,
  updateFit,
  counts,
  rackTitles,
  stateLabels,
  openBrowser,
  slotKindOf,
  placeModule,
  validateCandidate,
  violationsOf,
  chargeSpecOf,
  groupsOf,
  applyChargeToAll,
  mutationOptions,
  onMutationSelect,
});
const {
  gauges: gaugePreview,
  previewStats,
  previewSlot,
  previewBlocked,
} = useFitPreview({
  fit,
  stats,
  counts,
  target: targetSlot,
  slotKindOf,
  calculate: async (candidate, placing) => {
    if (engineStatus.value !== 'ready') {
      return undefined;
    }
    const result = await calculateFit(candidate);
    const blocked = placing
      ? blockingViolation((result.violations ?? []) as Violation[])
      : undefined;
    return { stats: result.stats, blocked: blocked && violationText(blocked) };
  },
  noFreeSlot: (kind) => i18n.t('fitting.window.noFreeSlot', { slot: rackTitles.value[kind] }),
});

/** 反应装甲硬化器（组 1150）：装了才显示自适应开关 */
const hasReactiveArmor = computed(() =>
  fit.value.items.some((item) => indexByType.value.get(item.type_id)?.[2] === 1150),
);

/** 菜单项太多时每一层都限制高度，出滚动条 */
const menuProps = () => ({ style: 'max-height: 60vh' });

const { groupedViolations, savedFits, saveFit, loadSaved, removeSaved } = useFitSaved({
  violations,
  violationText,
  i18n,
  typeName,
  fittingStore,
  hasShip,
  flash,
  fitName,
  fit,
  activeId,
  activeTab,
  tabs,
  mode,
  showBrowser,
  persistTabs,
  closeBay,
  activateTab,
  newTab,
});
const {
  exportFormat,
  exportText,
  exportBusy,
  openExport,
  exportFormats,
  copyExport,
  downloadExport,
  shareLink,
} = useFitExport({
  activeTab,
  fit,
  fitName,
  englishName,
  typeName,
  flash,
  showExport,
  i18n,
  counts,
});
const { loadShipModes, shipModes, onSelectMode } = useFitModes({
  fit,
  lang,
  conditions,
  skills,
  updateFit,
  recalculate,
});
const {
  shipFromQuery,
  importFromQuery,
  importFormatOptions,
  importPlaceholder,
  importFit,
  openCharacterFitting,
} = useFitImport({
  onShip,
  route,
  router,
  skillStore,
  flash,
  i18n,
  importFormat,
  tabs,
  activeTab,
  fit,
  history,
  fitName,
  activeId,
  conditions,
  selected,
  slotFilter,
  importError,
  importText,
  showImport,
  shipDogma,
  shipCapacity,
  isStructureType,
  closeBay,
  newTab,
  replaceTab,
  clone,
  persist,
  recalculate,
  loadShipModes,
  importSingle,
});
const {
  sections,
  esiShipTypes,
  busy,
  esiNotice,
  showSaveAs,
  saveForm,
  editInFull,
  resumeEditing,
  question,
  answer,
  unsavedTabs,
  loadList,
  openEsi,
  save,
  openSaveAs,
  saveAs,
  removeEsi,
  canRemove,
  removeCurrent,
  requestCloseTab,
} = useFitEsi({
  tabs,
  activeTabId,
  activeTab,
  activeId,
  fit,
  fitName,
  history,
  hasShip,
  fittingStore,
  mode,
  showBrowser,
  flash,
  i18n,
  router,
  activateTab,
  closeTab,
  persistTabs,
  clone,
  saveFit,
  removeSaved,
  openCharacterFitting,
});
const esiListProps = computed(() => ({
  sections: sections.value,
  link: activeTab.value?.esi,
  busy: busy.value,
  typeName,
}));
const { ammo } = useFitAmmo({ fit, attrOf });
const { onKeydown } = useFitKeys({
  flash,
  i18n,
  importFormat,
  importText,
  importError,
  showImport,
  hasShip,
  showExport,
  importFit,
  hasTextSelection,
  redoFit,
  undoFit,
  openExport,
});

/** 量子核心拖到任何位置都装进核心槽；返回 true 表示已处理 */
const dropCore = (payload: SlotDropPayload): boolean => {
  if (payload.kind !== 'type' || !isCore(payload.typeID)) {
    return false;
  }
  placeCore(payload.typeID);
  return true;
};

// 装备索引晚于第一次计算加载完时，补算一次（排除无效的深渊装备）
watch(abyssalTypes, () => void recalculate());

watch(lang, () => {
  nameTick.value++;
});

/** 从上到下是校准值、CPU、能量栅格；预览时显示装上后的剩余量，前面加上剩余量的变化 */
const sideResources = computed(() => {
  const after = new Map(resourceRows(previewStats.value).map((row) => [row.key, row]));
  return resources.value
    .map((row) => {
      const next = after.get(row.key);
      if (!next || (next.left === row.left && next.total === row.total)) {
        return { ...row, delta: '', tone: undefined };
      }
      const change = next.free - row.free;
      return {
        ...next,
        delta: `${change < 0 ? '−' : '+'}${fixedNumber(Math.abs(change), row.digits)}`,
        tone: change < 0 ? 'worse' : 'better',
      };
    })
    .sort((x, y) => Number(y.key === 'calibration') - Number(x.key === 'calibration'));
});

/** 扁平的 32 像素图标没有留白，缩小一点才和其他舱一样大 */
const FLAT_ART = new Set(['fighterbay', 'boosterhold']);

const VIEWS = [
  { mode: 'ring', art: 'tabhardware', label: 'fitting.window.ringView' },
  { mode: 'list', art: 'filtericonskills', label: 'fitting.window.listView' },
] as const;

/** 技能不够单独用一个图标计数，其余超限合在一起 */
const skillViolations = computed(
  () => groupedViolations.value.find((group) => group.key === 'skill')?.count ?? 0,
);
const otherViolations = computed(
  () => groupedViolations.value.filter((group) => group.key !== 'skill').length,
);

onMounted(async () => {
  bindViewport();

  restoreTabs();
  resumeEditing();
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
  void loadMutationData();
  void skillStore.ensureSkillIDs().catch(() => undefined);
  void getSearchRowMap().then(setSearchRows);
  await loadEngine();
  await importFromQuery();
  await shipFromQuery();
});

onBeforeUnmount(() => {
  unbindViewport();
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('pagehide', flushTabs);
});
</script>

<style scoped>
/* 游戏装配窗口：深色底，琥珀色高亮，三栏。颜色沿用 theme.css 的变量。 */
.fw {
  --fw-amber: #d7a34a;
  position: relative;
  border: 1px solid var(--line-strong);
  background: var(--panel);
  color: var(--text);
}

.fw-mutation {
  position: absolute;
  bottom: var(--s6);
  left: var(--s6);
  z-index: 20;
  width: 300px;
  height: calc(clamp(640px, calc(100vh - 170px), 900px) - 2 * var(--s6));
}

.mode-tablet .fw-mutation,
.mode-mobile .fw-mutation {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  width: auto;
  height: auto;
  max-height: 55vh;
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

.fw-tab-unsaved {
  color: var(--fw-amber);
  font-size: 9px;
}

.fw-esi-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  margin: var(--s4) var(--s6) 0;
}

.fw-question {
  margin: 0;
}

.fw-empty-fits {
  width: min(360px, 100%);
  max-height: 420px;
  overflow-y: auto;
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
  align-items: center;
  border-bottom: 1px solid var(--line-soft);
}

.fw-history-row.is-snapshot .fw-history-label {
  color: var(--ok);
}

.fw-history-open {
  display: flex;
  flex: 1;
  align-items: baseline;
  gap: var(--s4);
  min-width: 0;
  padding: 5px 8px;
  border: 0;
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
  min-width: 0;
}

.fw-history-label small {
  display: block;
  color: var(--muted);
  font-size: var(--t-xs);
}

.fw-history-ship {
  color: var(--muted);
}

.fw-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s4);
}

/* 变化量排在数值左边，不占位置：出现和消失都不会挤动数值 */
.fw-resource-delta {
  position: absolute;
  right: calc(100% + 0.6em);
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

.fw-violations-art {
  width: 18px;
  height: 18px;
  margin-bottom: -4px;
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
  max-height: 60vh;
  overflow-y: auto;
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

.fw-violation-line {
  margin-top: 4px;
}

.fw-violation-line b {
  color: var(--text-soft);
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

.fw-notice-undo {
  border: 0;
  background: transparent;
  color: var(--accent);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.fw-bay-wrap.is-drop > .fw-bay {
  outline: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(255, 255, 255, 0.08);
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
  position: relative;
  color: var(--fw-resource, #8b949a);
  white-space: nowrap;
}

.fw-resource-value .is-better {
  color: #7fc04a;
}

.fw-resource-value .is-worse {
  color: #f0453c;
}

/* 中栏太窄时放不下变化量，只显示结果 */
@container fit-center (max-width: 479.98px) {
  .fw-resource-delta {
    display: none;
  }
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

.fw-export-note {
  color: var(--muted);
  font-size: var(--t-sm);
}

.fw-import-error {
  color: #ff8a80;
  font-size: var(--t-sm);
}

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
/* ---------- 向游戏窗口靠拢 ---------- */
.fw {
  --panel: #0d0f11;
  --panel-sub: #111416;
  --panel-2: #181b1e;
  --panel-inset: #101315;
}

.fw-title .fw-tabs {
  flex: 0 1 auto;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
}

.fw-btn {
  border-color: #5a4d30;
  background: #15140f;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%);
}

.fw-head {
  position: relative;
  align-items: flex-start;
}

.fw-ident,
.fw-ident-line {
  display: flex;
  gap: var(--s3);
}

.fw-ident {
  flex-direction: column;
  align-items: flex-start;
}

.fw-ident-line {
  align-items: center;
}

.fw-ident .fw-name {
  width: 180px;
  field-sizing: content;
  min-width: 80px;
  max-width: 240px;
}

.fw-violations {
  display: flex;
  gap: var(--s5);
  padding: 2px 8px;
  border: 0;
  background: transparent;
}

.fw-warn {
  display: flex;
  align-items: flex-start;
  gap: 2px;
}

.fw-warn.is-skill {
  color: #f0961e;
}

.fw-violations-art {
  width: 24px;
  height: 24px;
  margin: 0;
}

.is-other .fw-violations-art {
  filter: brightness(0) saturate(100%) invert(31%) sepia(80%) saturate(2200%) hue-rotate(340deg);
}

.is-skill .fw-violations-art {
  filter: brightness(0) saturate(100%) invert(62%) sepia(90%) saturate(1500%);
}

.fw-btn.is-temp-skills {
  color: var(--fw-amber);
}

.fw-tools,
.fw-views {
  display: flex;
  gap: 4px;
}

.fw-view {
  display: grid;
  place-items: center;
  width: 48px;
  height: 44px;
  padding: 0;
  border: 0;
  background: #171a1c;
  cursor: pointer;
}

.fw-view img {
  width: 30px;
  height: 30px;
}

.fw-view.is-active {
  background: #6b5830;
}

.mode-desktop .fw-center:has(.fw-head.is-ring) :deep(.ring) {
  max-width: min(660px, calc(clamp(640px, 100vh - 170px, 900px) - 100px));
}

/* 建筑的服务槽在圆环下面再占一行 */
.mode-desktop .fw-center:has(.fw-head.is-ring) :deep(.ring.has-services) {
  max-width: min(660px, calc(clamp(640px, 100vh - 170px, 900px) - 160px));
}

.fw-center {
  container: fit-center / inline-size;
}

/* 圆环模式：两个方钮在左侧、工具在右上，都不占圆环的高度。中栏窄时会盖住槽位，就照常排在圆环上下 */
@container fit-center (min-width: 628px) {
  .fw-head.is-ring {
    z-index: 2;
    /* 圆环四角是空的：舰名、工具和资源叠在角上，整窗高度留给圆环 */
    margin-bottom: -56px;
    pointer-events: none;
  }

  .fw-head.is-ring > *,
  .fw-center:has(.fw-head.is-ring) .fw-resources > * {
    pointer-events: auto;
  }

  .mode-desktop .fw-center:has(.fw-head.is-ring) .fw-resources {
    position: relative;
    z-index: 2;
    margin-top: -130px;
    pointer-events: none;
  }

  .fw-head.is-ring .fw-tools {
    flex-direction: column;
  }

  .fw-head.is-ring .fw-views {
    position: absolute;
    top: 110px;
    left: 0;
    flex-direction: column;
  }
}

/* 中栏窄时，各舱的弹窗以整条资源区为准、和中栏同宽，不从右边伸出去被切掉 */
@container fit-center (max-width: 627.98px) {
  .fw-resources {
    position: relative;
  }

  .fw-bays,
  .fw-bay-wrap {
    position: static;
  }

  .fw-bay-popover {
    right: 0;
    bottom: calc(100% + 8px);
    left: 0;
    width: auto;
    max-width: none;
    /* 矮窗口的列表视图上面只有四百来像素，再高关闭按钮就顶出去了 */
    max-height: min(62vh, 380px);
  }
}

/* 手机：资源区上面没有多少地方，往下展开 */
.mode-mobile .fw-resources {
  position: relative;
}

.mode-mobile .fw-bays,
.mode-mobile .fw-bay-wrap {
  position: static;
}

.mode-mobile .fw-bay-popover {
  top: calc(100% + 8px);
  right: 0;
  bottom: auto;
  left: 0;
  width: auto;
  max-width: none;
  max-height: 62vh;
}

.fw-bays {
  display: grid;
  grid-template-columns: auto auto;
  align-content: end;
  gap: 6px var(--s6);
}

.fw-bay {
  gap: var(--s4);
}

.fw-bay-art {
  width: 32px;
  height: 32px;
}

.fw-bay-art.is-flat {
  padding: 4px;
  opacity: 0.85;
}

.fw-bay-value {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
  white-space: nowrap;
}

/* 校准值、CPU、能量栅格在右下竖排 */
.fw-resources {
  flex-wrap: nowrap;
  justify-content: space-between;
}

.fw-resource-column {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* 手机：三项资源在各舱下面横排，不和各舱挤一行 */
.mode-mobile .fw-resources {
  flex-wrap: wrap;
  gap: var(--s4);
}

.mode-mobile .fw-resource-column {
  flex: 1 1 100%;
  flex-direction: row;
  flex-wrap: wrap;
  justify-content: space-between;
}

.fw-right {
  overflow: hidden;
}

.fw-right-scroll {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--s4);
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}

.fw-right .fw-price {
  align-self: flex-end;
  display: flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: transparent;
  color: var(--text);
  font-size: var(--t-md);
}

.fw-price-icon {
  width: 20px;
  height: 18px;
  fill: #8f999f;
}

.fw-price-box {
  fill: none;
  stroke: #b9c2c8;
  stroke-width: 1.6;
}

.mode-mobile .fw-right,
.mode-mobile .fw-right-scroll {
  overflow: visible;
}
</style>

<style>
.fw-modal {
  width: min(560px, 94vw);
}

.fw-modal.is-wide {
  width: min(980px, 96vw);
}

.fw-modal.is-heat {
  width: min(760px, 96vw);
}
</style>
