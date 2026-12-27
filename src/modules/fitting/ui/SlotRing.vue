<template>
  <div
    ref="ringElement"
    class="ring"
    :class="{ 'has-services': counts.service > 0 }"
    role="group"
    :aria-label="shipName"
    @click="
      onRingClick($event);
      hideGauge();
    "
    @dragover.prevent="onRingDragOver"
    @drop.prevent="onRingDrop"
  >
    <component
      :is="ShipStage"
      v-if="modelOn"
      class="ring-model"
      :style="modelStyle"
      :ship="fit.ship.type_id"
      :name="shipName"
      :subsystems="subsystems"
      :highs="highs"
      :stance="stance"
      @ready="modelReady = $event"
      @none="modelNone = $event"
    />
    <svg
      class="ring-svg"
      :class="{ 'has-model': modelOn, 'is-model-ready': modelReady }"
      viewBox="-3 -3 106 106"
      aria-hidden="true"
    >
      <defs>
        <!-- 黑圈内沿的浅色细线：取 fittingbase_basecircle 形状的边（含四处缺口） -->
        <filter id="ring-edge" x="0" y="0" width="100" height="100" filterUnits="userSpaceOnUse">
          <feMorphology in="SourceAlpha" operator="erode" radius="0.45" result="inner" />
          <feComposite in="SourceAlpha" in2="inner" operator="out" result="edge" />
          <feFlood flood-color="#c8d4dc" flood-opacity="0.24" />
          <feComposite in2="edge" operator="in" />
        </filter>
        <!-- 只留内沿，外沿的边裁掉 -->
        <clipPath id="ring-edge-clip">
          <circle cx="50" cy="50" :r="geo.edgeClip" />
        </clipPath>
        <radialGradient id="ring-disc" cx="50%" cy="46%" r="60%">
          <stop offset="0%" class="disc-stop-0" />
          <stop offset="55%" class="disc-stop-1" />
          <stop offset="100%" class="disc-stop-2" />
        </radialGradient>
        <clipPath id="ring-clip"><circle cx="50" cy="50" :r="geo.outer" /></clipPath>
        <!-- 超载格子中间偏亮（客户端 slotoverheated） -->
        <radialGradient id="ring-heat">
          <stop offset="0%" class="heat-stop-0" />
          <stop offset="100%" class="heat-stop-1" />
        </radialGradient>
        <!-- 无效装备的斜纹（客户端 modulewarningframe） -->
        <pattern
          id="ring-hatch"
          patternUnits="userSpaceOnUse"
          width="1.6"
          height="1.6"
          patternTransform="rotate(45)"
        >
          <rect width="0.55" height="1.6" class="hatch-line" />
        </pattern>
      </defs>

      <!-- 全息圆盘铺满整个圆：渐变 + 舰船渲染图（不画网格） -->
      <circle cx="50" cy="50" :r="geo.outer" fill="url(#ring-disc)" class="ring-disc" />
      <image
        v-if="renderUrl && (!modelOn || modelNone)"
        :href="renderUrl"
        :x="50 - geo.outer"
        :y="50 - geo.outer"
        :width="geo.outer * 2"
        :height="geo.outer * 2"
        clip-path="url(#ring-clip)"
        preserveAspectRatio="xMidYMid slice"
        class="ring-ship"
      />

      <!-- 客户端的环底：外圈放资源弧和硬点，里面半透明的一圈放槽位 -->
      <image
        :href="baseUrl"
        :x="50 - geo.base / 2"
        :y="50 - geo.base / 2"
        :width="geo.base"
        :height="geo.base"
        class="ring-base"
      />
      <g clip-path="url(#ring-edge-clip)" class="ring-edge">
        <image
          :href="edgeUrl"
          :x="50 - geo.base / 2"
          :y="50 - geo.base / 2"
          :width="geo.base"
          :height="geo.base"
          filter="url(#ring-edge)"
        />
      </g>

      <!-- 这艘船没有的槽位位置：游戏里留着很浅的占位格 -->
      <path
        v-for="angle in vacantAngles"
        :key="angle"
        :d="vacantTile"
        :transform="`translate(50 50) rotate(${angle})`"
        class="ring-vacant"
      />

      <!-- 最外圈：资源弧（CPU / 电网在右下，校准值在左上）和硬点（左上炮台、右上发射器），规则见 ringGeometry.ts -->
      <g
        v-for="gauge in gaugeArcs"
        :key="gauge.key"
        class="ring-gauge"
        :class="[`gauge-${gauge.key}`, { 'is-over': gauge.over }]"
        @mouseenter="onGaugeEnter($event, gauge.key)"
        @mouseleave="hideGauge"
        @click.stop="onGaugeClick($event, gauge.key)"
      >
        <path :d="gauge.base" class="gauge-base" />
        <path v-if="gauge.band" :d="gauge.band" class="gauge-band" />
        <line
          v-for="tick in gauge.ticks"
          :key="tick.i"
          :x1="tick.x1"
          :y1="tick.y1"
          :x2="tick.x2"
          :y2="tick.y2"
          :class="{ 'is-long': tick.long, 'is-origin': tick.origin }"
        />
        <path
          v-if="gauge.change"
          :d="gauge.change.path"
          class="gauge-preview"
          :class="[`is-${gauge.change.kind}`]"
        />
      </g>

      <g v-for="group in hardpointGroups" :key="group.key" class="ring-hardpoints">
        <!-- 照客户端的 16 像素图标描成矢量，放大不糊 -->
        <g
          class="hardpoint-icon"
          :transform="`translate(${group.icon.x} ${group.icon.y}) scale(${hpIconScale}) translate(-8 -7.5)`"
        >
          <template v-if="group.key === 'turret'">
            <path d="M6 4 H13 V5 H15 V6 H14 V7 H5 V6 H1 V5 H6 Z" />
            <path d="M8 7 H12 L11 8 H10 V9 H12 V10 H6 V9 H7 V8 H8 Z" class="hardpoint-neck" />
            <path d="M3 10 H13 V11 H3 Z" class="hardpoint-foot" />
          </template>
          <template v-else>
            <path d="M3 4 H12 V5 H3 Z" />
            <path
              fill-rule="evenodd"
              d="M1 5 H14 V8 H1 Z M2.5 6 h2 v1.4 h-2 Z M6.5 6 h2 v1.4 h-2 Z M10.5 6 h2 v1.4 h-2 Z"
            />
            <path d="M3 8 H12 V9 H3 Z M4 9 H11 V10 H4 Z" class="hardpoint-neck" />
            <path d="M2 10 H13 V11 H2 Z" class="hardpoint-foot" />
          </template>
        </g>
        <circle
          v-for="dot in group.dots"
          :key="dot.i"
          :cx="dot.x"
          :cy="dot.y"
          :r="hpDotR"
          class="hardpoint-dot"
          :class="{ 'is-used': dot.used }"
        />
      </g>
    </svg>

    <!-- 槽位组记号：左键在装备浏览器里筛选这类槽位，右键或长按打开整组菜单 -->
    <button
      v-for="mark in rackMarks"
      :key="mark.rack"
      type="button"
      class="ring-rack-mark"
      :style="mark.style"
      v-tip="mark.label"
      :aria-label="mark.label"
      :data-rack-mark="mark.rack"
      @click.stop="onMarkClick(mark.rack)"
      @contextmenu.prevent.stop="onMarkMenu(mark.rack, $event)"
      @pointerdown="onMarkPress(mark.rack, $event)"
      @pointerup="cancelMarkPress"
      @pointerleave="cancelMarkPress"
      @pointercancel="cancelMarkPress"
    >
      <img :src="mark.art" alt="" draggable="false" />
    </button>

    <template v-for="rack in racks" :key="rack.kind">
      <template v-for="slot in rack.slots" :key="`${rack.kind}-${slot.index}`">
        <button
          type="button"
          class="slot"
          :class="[
            `is-${slot.state}`,
            `kind-${rack.kind}`,
            rack.frame ? 'is-frame' : 'is-tile',
            {
              'is-invalid': slot.invalid,
              'is-over': slot.over,
              'is-structure': structure,
              'is-target': !slot.item && target?.kind === rack.kind && target.index === slot.index,
              'is-dragover': dragOver === `${rack.kind}-${slot.index}`,
            },
          ]"
          :style="slot.style"
          v-tip="slot.item ? undefined : slot.name"
          :data-own-names="slot.item ? '' : undefined"
          :aria-label="slot.name"
          :data-slot-kind="rack.kind"
          :data-slot-index="slot.index"
          :draggable="Boolean(slot.item)"
          @mouseenter="showActions(rack.kind, slot.index)"
          @mouseleave="hideActions"
          @focus="showActions(rack.kind, slot.index)"
          @blur="hideActions"
          @pointerdown="pointerType = $event.pointerType"
          @keydown.delete.prevent="emit('unfit-slot', rack.kind, slot.index)"
          @dragstart="onDragStart($event, rack.kind, slot.index, slot.item)"
          @dragend="onDragEnd"
          @dragover.prevent.stop="onDragOver(rack.kind, slot.index)"
          @dragleave="onDragLeave(rack.kind, slot.index)"
          @drop.prevent.stop="onDrop($event, rack.kind, slot.index)"
          @click.stop="onSlotClick(rack.kind, slot.index, $event)"
          @contextmenu.prevent="emit('menu', rack.kind, slot.index, $event)"
        >
          <!-- 装备格：SVG 扇环（底板、内填、四角斜角块、开启标记、外侧弹药小格；装了弹药时图标显示弹药） -->
          <svg v-if="!rack.frame" class="slot-shape" :viewBox="tileArt.viewBox" aria-hidden="true">
            <path :d="tileArt.plate" class="tile-plate" />
            <path :d="tileArt.fill" class="tile-fill" />
            <path v-if="slot.item?.state === 'overload'" :d="tileArt.fill" fill="url(#ring-heat)" />
            <path
              v-if="slot.invalid"
              :d="tileArt.fill"
              fill="url(#ring-hatch)"
              class="tile-hatch"
            />
            <template v-if="slot.studs">
              <path v-for="(d, n) in tileArt.studs" :key="`s${n}`" :d="d" class="tile-stud" />
            </template>
            <path v-if="slot.lit" :d="tileArt.tab" class="tile-tab" />
            <template v-if="slot.ammo">
              <path
                v-for="(d, n) in tileArt.cells"
                :key="`c${n}`"
                :d="d"
                class="tile-cell"
                :class="{ 'is-loaded': n < slot.cells }"
              />
            </template>
          </svg>
          <template v-else>
            <span class="slot-plate"></span>
          </template>
          <span class="slot-face" :style="rack.frame ? undefined : tileArt.faceStyle">
            <img
              v-if="slot.item"
              class="slot-icon"
              :src="iconUrl(slot.item.charge?.type_id ?? slot.item.type_id, true)"
              :alt="slot.name"
              loading="lazy"
              draggable="false"
            />
            <img
              v-else-if="ghostAt(rack.kind, slot.index)"
              class="slot-icon is-ghost"
              :src="iconUrl(ghostAt(rack.kind, slot.index)!, true)"
              alt=""
              draggable="false"
            />
            <img
              v-else
              class="slot-empty-icon"
              :class="{ 'is-inward': rack.kind === 'subsystem' }"
              :src="slot.emptyIcon"
              alt=""
              draggable="false"
            />
          </span>
          <img
            v-if="slot.group"
            class="slot-group"
            :style="tileArt.groupStyle"
            :src="clientArtUrl(`73_16_${176 + Math.min(slot.group, 8)}`)"
            :alt="String(slot.group)"
            draggable="false"
          />
          <i v-if="slot.item?.mutation" class="slot-mutated" aria-hidden="true"></i>
          <i v-if="slot.invalid" class="slot-invalid" aria-hidden="true">!</i>
          <i v-if="heatLoss?.[`${rack.kind}-${slot.index}`]" class="slot-heat num">{{
            heatLoss[`${rack.kind}-${slot.index}`]!.text
          }}</i>
        </button>
      </template>
    </template>

    <p v-if="blocked" class="ring-blocked" role="status">{{ blocked }}</p>

    <!-- 悬停按钮（和游戏一样从槽位往圆心排）；触屏点一下槽位显示 -->
    <div
      v-if="actions"
      class="slot-actions"
      :style="actions.style"
      @mouseenter="keepActions"
      @mouseleave="hideActions"
      @focusin="keepActions"
      @focusout="hideActions"
    >
      <template v-for="(action, i) in actions.list" :key="action.key">
        <span
          v-if="action.icon"
          class="slot-action is-label"
          :style="{ '--i': i }"
          aria-hidden="true"
        >
          <img :src="action.icon" alt="" draggable="false" />
        </span>
        <component
          :is="action.href ? 'a' : 'button'"
          v-else
          class="slot-action"
          :style="{ '--i': i }"
          :href="action.href"
          :target="action.href ? '_blank' : undefined"
          :rel="action.href ? 'noopener' : undefined"
          :type="action.href ? undefined : 'button'"
          v-tip="action.title"
          :aria-label="action.title"
          :data-action="action.key"
          @click.stop="action.run?.()"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path :d="ACTION_GLYPHS[action.glyph!]" />
          </svg>
        </component>
      </template>
    </div>

    <!-- 信息浮窗贴着槽位，放在背向圆心的一侧，不挡住悬停按钮；拖动时不显示 -->
    <Teleport v-if="tip" to="body">
      <div
        ref="tipElement"
        class="slot-tip"
        data-popup
        role="tooltip"
        :style="{
          ...tip.style,
          background: theme.popoverColor,
          boxShadow: theme.boxShadow2,
          borderRadius: theme.borderRadius,
        }"
      >
        <ItemTooltip
          :typeID="tip.item.type_id"
          :chargeTypeID="tip.item.charge?.type_id"
          :stateLabel="stateTitles?.[tip.item.state]"
          :chargeLoad="tip.loadText"
          :warning="tip.over ? overLabel : tip.invalid ? invalidLabel : undefined"
          :mutation="tip.item.mutation"
          :note="heatLoss?.[tip.key]?.title"
        />
      </div>
    </Teleport>

    <Teleport v-if="gaugeTip && gaugeDetail" to="body">
      <div
        class="gauge-tip"
        data-popup
        role="tooltip"
        :style="{
          left: `${gaugeTip.x}px`,
          top: `${gaugeTip.y}px`,
          background: theme.popoverColor,
          color: theme.textColor2,
          boxShadow: theme.boxShadow2,
          borderRadius: theme.borderRadius,
        }"
      >
        <b>{{ t(`fitting.window.gauge.${gaugeDetail.key}`) }}</b>
        <span>{{ gaugeDetail.used }} / {{ gaugeDetail.total }} ({{ gaugeDetail.percent }})</span>
        <span :class="{ 'is-over': gaugeDetail.over }">
          {{ t(`fitting.window.gauge.${gaugeDetail.over ? 'over' : 'remaining'}`) }}
          {{ gaugeDetail.rest }}
        </span>
      </div>
    </Teleport>

    <!-- 建筑的服务槽：没有的位置留很浅的方格，标题在这一排下面 -->
    <template v-if="counts.service > 0">
      <span
        v-for="(style, n) in vacantServices"
        :key="`service-vacant-${n}`"
        class="ring-service-vacant"
        :style="style"
        aria-hidden="true"
      ></span>
      <span class="ring-service-title" :style="serviceTitleStyle">{{
        t('fitting.slots.service')
      }}</span>
    </template>

    <!-- 建筑的量子核心：圆盘里单独一格，点一下装上或取下 -->
    <button
      v-if="core"
      type="button"
      class="slot is-frame kind-core"
      :class="core.installed ? 'is-online' : 'is-empty'"
      :style="coreStyle"
      v-tip="coreTitle"
      :aria-label="coreTitle"
      :aria-pressed="core.installed"
      @click.stop="emit('core')"
    >
      <span class="slot-plate"></span>
      <span class="slot-face">
        <img
          v-if="core.installed"
          class="slot-icon"
          :src="iconUrl(core.typeID, true)"
          :alt="core.name"
          draggable="false"
        />
        <span v-else class="slot-glyph">QC</span>
      </span>
    </button>

    <!-- T3 驱逐舰的模式：左侧的圆形按钮，当前模式青色高亮 -->
    <button
      v-for="mode in modeSlots"
      :key="`mode-${mode.typeID}`"
      type="button"
      class="slot-mode"
      :class="{ 'is-current': mode.current }"
      :style="mode.style"
      v-tip="mode.name"
      :aria-label="mode.name"
      :aria-pressed="mode.current"
      @click="emit('mode', mode.typeID)"
    >
      <i v-if="mode.current" class="slot-mode-glow" aria-hidden="true"></i>
      <img :src="mode.art" alt="" draggable="false" />
    </button>

    <button
      v-if="modelsAvailable()"
      type="button"
      class="ring-model-toggle"
      :class="{ 'is-on': modelOn }"
      v-tip="t('fitting.window.model3d')"
      :aria-label="t('fitting.window.model3d')"
      :aria-pressed="modelOn"
      data-test="ring-model-toggle"
      @click.stop="modelOn = !modelOn"
    >
      3D
    </button>
  </div>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useThemeVars } from 'naive-ui';
import { gaugeInfo } from '@/modules/fitting/domain/gaugeInfo';
import { endFitDrag, fitDrag, startFitDrag, setIconDragImage } from './dragState';
import type { GaugePreview, PreviewSlot } from './useFitPreview';
import type { Fit, FitItem, State } from '@eveshipfit/dogma-engine';
import { getImageUrl } from '@/core/images';
import { itemAt, itemsOf, slotIndexes, type RackKind } from '@/modules/fitting/domain/model';
import { useRouter } from 'vue-router';
import { groupOf } from '@/modules/fitting/domain/weaponGroups';
import { useRingModel } from '@/modules/fitting/ui/useRingModel';
import { modelsAvailable } from '@/core/backend/models';
import { ShipStage, type Stance } from '@/modules/items';
import type { StructureCore } from '@/modules/fitting/ui/useFitCore';
import type { HeatLoss } from '@/modules/fitting/ui/useFitHeat';
import ItemTooltip from '@/modules/fitting/ui/ItemTooltip.vue';
import { clientArtUrl } from '@/modules/fitting/ui/clientArt';
import {
  RING,
  annularSector,
  tileShape,
  gaugeArc,
  tileMarks,
  hardpointLayout,
  placeSlot,
  rackMarkPlacement,
  polar,
  type GaugeKey,
} from './ringGeometry';

export interface RingGauge {
  used: number;
  total: number;
}

export interface RingMode {
  typeID: number;
  name: string;
  /** 战术驱逐舰这个模式的外形 */
  stance?: Stance;
}

/** 拖放负载：从浏览器拖新装备，或把已有槽位的装备拖到另一个槽位 */
export interface SlotDropPayload {
  kind: 'type' | 'slot';
  typeID: number;
  categoryID?: number;
  slotKind?: RackKind;
  fromKind?: RackKind;
  fromIndex?: number;
  /** 列表模式按住 Ctrl 拖到空槽：复制而不是移动（PyFa 的写法） */
  copy?: boolean;
}

const { t } = useI18n();
const theme = useThemeVars();

const props = defineProps<{
  fit: Fit;
  counts: Record<RackKind, number>;
  names: Map<number, string>;
  shipName: string;
  emptyLabels: Record<RackKind, string>;
  /** 点过的空槽：下一件装备装到这里 */
  target?: { kind: RackKind; index: number };
  /** 高槽旁的分组开关：`group` 还有能分组的，`ungroup` 已经分好；没有可分组的不显示 */
  /** 电源按钮的提示 */
  stateTitles?: Record<State, string>;
  gauges?: { cpu: RingGauge; power: RingGauge; calibration: RingGauge };
  hardpoints?: { turret: RingGauge; launcher: RingGauge };
  /** 右键菜单打开时不弹装备提示，免得盖住菜单 */
  menuOpen?: boolean;
  /** 悬停或正在拖拽的装备装上/卸下后资源的变化 */
  preview?: GaugePreview;
  /** 悬停的装备会装进哪个空槽：在那里显示淡一些的图标 */
  ghost?: PreviewSlot;
  /** 悬停或拖着的装备装不上的原因 */
  blocked?: string;
  /** T3 驱逐舰的模式（其它舰船为空） */
  modes?: RingMode[];
  /** 建筑的量子核心；舰船没有 */
  core?: StructureCore;
  /** 弹药装载比例（键 `${kind}-${index}`）；不能装弹药的装备没有条目 */
  ammo?: Map<string, { ratio: number; count: number }>;
  /** 无效装备所在的槽位（键 `${kind}-${index}`）：不参与计算，标橙色警告 */
  invalid?: Set<string>;
  invalidLabel?: string;
  /** 装着装备但船上没有的槽位（键 `${kind}-${index}`）：缺子系统时留在原位，染成暗红 */
  over?: Set<string>;
  overLabel?: string;
  /** 子系统类型 → 游戏里的槽位编号（125 核心、126 防御、127 攻击、128 推进） */
  subsystemSlots?: Map<number, number>;
  /** 超载装备比优化后的顺序早烧毁多少（键 `${kind}-${index}`） */
  heatLoss?: Record<string, HeatLoss>;
}>();

const emit = defineEmits<{
  select: [kind: RackKind, index: number, event?: MouseEvent];
  activate: [kind: RackKind, index: number, event: MouseEvent];
  power: [kind: RackKind, index: number];
  unload: [kind: RackKind, index: number];
  'unfit-slot': [kind: RackKind, index: number];
  toggle: [kind: RackKind, index: number];
  menu: [kind: RackKind, index: number, event: MouseEvent];
  'rack-filter': [kind: RackKind];
  'rack-menu': [kind: RackKind, at: { clientX: number; clientY: number }];
  mode: [typeID: number];
  core: [];
  drop: [kind: RackKind, index: number, payload: SlotDropPayload];
  'drop-ring': [payload: SlotDropPayload];
  unfit: [payload: SlotDropPayload];
}>();

const dragOver = ref<string>();
const dragHandled = ref(false);
const dragCancelled = ref(false);
const dragging = ref<SlotDropPayload>();

const ringElement = ref<HTMLElement>();
const ghostAt = (kind: RackKind, index: number) =>
  !fitDrag.value && props.ghost?.kind === kind && props.ghost.index === index
    ? props.ghost.typeID
    : undefined;

const onEscape = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    dragCancelled.value = true;
  }
};

const onDragStart = (
  event: DragEvent,
  kind: RackKind,
  index: number,
  item: FitItem | undefined,
) => {
  if (!item) {
    event.preventDefault();
    return;
  }
  const payload: SlotDropPayload = {
    kind: 'slot',
    typeID: item.type_id,
    slotKind: kind,
    fromKind: kind,
    fromIndex: index,
  };
  dragging.value = payload;
  dragHandled.value = false;
  dragCancelled.value = false;
  window.addEventListener('keydown', onEscape);
  startFitDrag({ source: 'ring', typeID: item.type_id, fromKind: kind, fromIndex: index });
  event.dataTransfer?.setData('application/x-eve-fit', JSON.stringify(payload));
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
  }
  setIconDragImage(event, iconUrl(item.type_id));
};

/** 只有放得进去的槽位才高亮 */
const onDragOver = (kind: RackKind, index: number) => {
  const wanted = fitDrag.value?.fromKind ?? fitDrag.value?.slotKind;
  const key = `${kind}-${index}`;
  dragOver.value = (wanted && wanted !== kind) || props.over?.has(key) ? undefined : key;
};

const onDragLeave = (kind: RackKind, index: number) => {
  if (dragOver.value === `${kind}-${index}`) {
    dragOver.value = undefined;
  }
};

const onDrop = (event: DragEvent, kind: RackKind, index: number) => {
  dragOver.value = undefined;
  endFitDrag();
  const raw = event.dataTransfer?.getData('application/x-eve-fit');
  if (!raw) {
    return;
  }
  try {
    const payload = JSON.parse(raw) as SlotDropPayload;
    // 落在槽位（哪怕是错误的槽位）就算一次有效放置，不触发 dragend 卸下
    dragHandled.value = true;
    // 船上没有的槽位不能再放东西
    if (props.over?.has(`${kind}-${index}`)) {
      return;
    }
    // 不能装配的物品不允许落到槽位上
    if (payload.slotKind && payload.slotKind !== kind) {
      return;
    }
    if (payload.kind === 'slot' && payload.fromKind !== kind) {
      return;
    }
    emit('drop', kind, index, payload);
  } catch {
    // 忽略非本应用的拖放数据
  }
};

/** 拖到圆环空白处：浏览器装备自动放置；已装装备卸下 */
const onRingDragOver = () => {
  dragOver.value = undefined;
};

const onRingDrop = (event: DragEvent) => {
  dragOver.value = undefined;
  endFitDrag();
  const raw = event.dataTransfer?.getData('application/x-eve-fit');
  if (!raw) {
    return;
  }
  try {
    const payload = JSON.parse(raw) as SlotDropPayload;
    dragHandled.value = true;
    emit('drop-ring', payload);
  } catch {
    // 忽略
  }
};

/** 拖拽结束但没落在槽位/圆环上：卸下（Esc 取消除外） */
const onDragEnd = () => {
  window.removeEventListener('keydown', onEscape);
  endFitDrag();
  const payload = dragging.value;
  if (payload && payload.kind === 'slot' && !dragHandled.value && !dragCancelled.value) {
    emit('unfit', payload);
  }
  dragging.value = undefined;
  dragHandled.value = false;
  dragCancelled.value = false;
};

/**
 * 坐标系：SVG viewBox 是 -3..103，圆心 (50, 50)，外沿半径 RIM。
 * 几何规则都在 ringGeometry.ts 里，以 R = 1 计算，这里只负责换算成画布单位和百分比。
 */
const RIM = 49.9;
const BOX = 106;
/** 环带外沿（资源刻度压在环带上，外面只剩外沿线） */
const BAND_OUTER = 0.985;
const geo = {
  outer: BAND_OUTER * RIM,
  /** 外圈黑环的内沿（环底贴图里半径 214 像素处）：舰船画面铺到这里，环带透出后面 */
  black: (214 / 232) * RIM,
  /** 环底贴图 512 像素，外沿线在半径 232 像素处 */
  base: (512 / 232) * RIM,
  /** 半径 214 和 230 像素之间的圆：裁掉黑圈外沿 */
  edgeClip: (224 / 232) * RIM,
};
const baseUrl = clientArtUrl('fittingbase');
const edgeUrl = clientArtUrl('fittingbase_basecircle');
const modeBase = `url("${clientArtUrl('utilbtnbaseandshadow')}")`;
const modeGlow = `url("${clientArtUrl('utilbtnglow')}")`;

/** 画布单位 → 容器百分比 */
const pct = (value: number): number => ((value + 3) * 100) / BOX;
/** R 的分数 → 容器宽度百分比 */
const span = (fraction: number): number => (fraction * RIM * 100) / BOX;

const point = (angle: number, radius: number) => {
  const p = polar(angle, radius / RIM);
  return { x: 50 + p.x * RIM, y: 50 + p.y * RIM };
};

/** 空槽显示客户端的槽位类型图标 */
const EMPTY_ICON: Record<Exclude<RackKind, 'subsystem'>, string> = {
  high: '81_64_7',
  medium: '81_64_6',
  low: '81_64_5',
  rig: '81_64_8',
  service: 'stationserviceslot',
};
/** 子系统从上到下：推进、攻击、防御、核心；游戏里的槽位编号和空槽图标 */
const SUBSYSTEMS = [
  { slot: 128, icon: '81_64_13' },
  { slot: 127, icon: '81_64_12' },
  { slot: 126, icon: '81_64_10' },
  { slot: 125, icon: '81_64_11' },
];
const FRAME_RACKS = new Set<RackKind>(['service']);
/** 改装件和子系统装上就一直生效，不按开启画成绿色 */
const PASSIVE_RACKS = new Set<RackKind>(['rig', 'subsystem']);

/** clean：环内装备图标用无角标版本；拖拽预览、弹药等其他图标保持默认 */
const iconUrl = (typeID: number, clean = false): string => {
  try {
    return getImageUrl({
      id: typeID,
      category: 'types',
      variation: 'icon',
      size: 64,
      style: clean ? 'clean' : undefined,
    });
  } catch {
    return '';
  }
};

const renderUrl = computed(() => {
  try {
    return getImageUrl({
      id: props.fit.ship.type_id,
      category: 'types',
      variation: 'render',
      size: 512,
    });
  } catch {
    return '';
  }
});

/* ---------- 圆盘里的 3D 舰船 ---------- */
const modelOn = useRingModel(modelsAvailable);
/** 画出来以后收起圆盘底色 */
const modelReady = ref(false);
/** 这艘船没有模型，照旧显示渲染图 */
const modelNone = ref(false);
watch(modelOn, () => {
  modelReady.value = false;
  modelNone.value = false;
});
const subsystems = computed(() => itemsOf(props.fit, 'subsystem').map((item) => item.type_id));
/** 高槽里的装备，船身上的炮台按槽位编号装；超出槽位数的不算 */
const highs = computed(() =>
  itemsOf(props.fit, 'high').flatMap(({ slot, type_id: type }) =>
    'index' in slot && slot.index < props.counts.high ? { slot: slot.index + 1, type } : [],
  ),
);
const stance = computed(
  () => props.modes?.find((mode) => mode.typeID === props.fit.ship.mode)?.stance,
);
/** 铺到黑环内沿；槽位按钮在它上层，不受影响 */
const modelStyle = {
  inset: `${pct(50 - geo.black)}%`,
};

const GAUGE_KEYS: GaugeKey[] = ['cpu', 'power', 'calibration'];
const OUT_IN = RING.GAUGE_IN * RIM;
const OUT_OUT = RING.GAUGE_OUT * RIM;

/** 环形扇面的 SVG 路径（角度从 a0 顺时针到 a1，a0 < a1） */
const sector = (a0: number, a1: number, r0: number, r1: number): string => {
  const p = (angle: number, r: number) => {
    const { x, y } = point(angle, r);
    return `${x.toFixed(3)} ${y.toFixed(3)}`;
  };
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${p(a0, r1)} A ${r1} ${r1} 0 ${large} 1 ${p(a1, r1)} L ${p(a1, r0)} A ${r0} ${r0} 0 ${large} 0 ${p(a0, r0)} Z`;
};

const arcSector = (arc: { from: number; to: number }, start: number, end: number): string => {
  const a = arc.from + (arc.to - arc.from) * start;
  const b = arc.from + (arc.to - arc.from) * end;
  return sector(Math.min(a, b), Math.max(a, b), OUT_IN, OUT_OUT);
};

/** 预览段：增加的接在已点亮部分之后（超出总量时红色），释放的是已点亮部分的末尾 */
const previewChange = (key: GaugeKey, arc: { from: number; to: number }, ratio: number) => {
  const change = props.preview?.[key];
  const used = props.gauges?.[key].used ?? 0;
  if (!change || Math.abs(change.delta) < 1e-6) {
    return undefined;
  }
  const next = used + change.delta;
  const nextRatio = Math.min(
    1,
    Math.max(0, change.total > 0 ? next / change.total : next > 0 ? 1 : 0),
  );
  const over = change.delta > 0 && next > change.total + 1e-9;
  const kind = change.delta < 0 ? 'free' : over ? 'over' : 'add';
  const start = Math.min(ratio, nextRatio);
  const end = Math.max(ratio, nextRatio);
  return end > start ? { kind, path: arcSector(arc, start, end) } : undefined;
};

/* ---------- 资源弧悬停数值 ---------- */
const gaugeTip = ref<{ key: GaugeKey; x: number; y: number }>();
let gaugeTimer: number | undefined;
const hideGauge = () => {
  window.clearTimeout(gaugeTimer);
  gaugeTip.value = undefined;
};
/** 弹在指针上方；横向和顶部夹在视口内（提示约 220×90） */
const openGauge = (key: GaugeKey, x: number, y: number) => {
  gaugeTip.value = {
    key,
    x: Math.max(118, Math.min(x, window.innerWidth - 118)),
    y: Math.max(108, y),
  };
};
const onGaugeEnter = (event: MouseEvent, key: GaugeKey) => {
  const { clientX: x, clientY: y } = event;
  window.clearTimeout(gaugeTimer);
  gaugeTimer = window.setTimeout(() => {
    openGauge(key, x, y);
  }, 350);
};
/** 触屏没有悬停：点按弹出，再点收起 */
const onGaugeClick = (event: MouseEvent, key: GaugeKey) => {
  const open = gaugeTip.value?.key === key;
  hideGauge();
  if (!open) {
    openGauge(key, event.clientX, event.clientY);
  }
};
const gaugeDetail = computed(() => {
  const key = gaugeTip.value?.key;
  const gauge = key ? props.gauges?.[key] : undefined;
  return key && gauge ? { key, ...gaugeInfo(key, gauge.used, gauge.total) } : undefined;
});
watch(fitDrag, hideGauge);
onBeforeUnmount(() => {
  window.clearTimeout(gaugeTimer);
  window.removeEventListener('keydown', onEscape);
});

const gaugeArcs = computed(() =>
  GAUGE_KEYS.map((key) => {
    const arc = gaugeArc(key);
    const gauge = props.gauges?.[key];
    const total = gauge?.total ?? 0;
    const raw = total > 0 ? (gauge?.used ?? 0) / total : (gauge?.used ?? 0) > 0 ? Infinity : 0;
    const over = raw > 1 + 1e-9;
    const ratio = Math.min(1, Math.max(0, raw));
    const litEnd = arc.from + (arc.to - arc.from) * ratio;
    const base = sector(Math.min(arc.from, arc.to), Math.max(arc.from, arc.to), OUT_IN, OUT_OUT);
    const band =
      gauge && ratio > 0
        ? sector(Math.min(arc.from, litEnd), Math.max(arc.from, litEnd), OUT_IN, OUT_OUT)
        : '';
    const count = Math.round(Math.abs(arc.to - arc.from) / RING.TICK_PITCH) + 1;
    const ticks = Array.from({ length: count }, (_, i) => {
      const at = i / (count - 1);
      const angle = arc.from + (arc.to - arc.from) * at;
      // 校准值弧只在两端用长刻度
      const long = key === 'calibration' ? i === 0 || i === count - 1 : i % 10 === 0;
      const a = point(angle, OUT_IN);
      const b = point(angle, (long ? RING.TICK_LONG : RING.TICK_SHORT) * RIM);
      return {
        i,
        long,
        // CPU 和电网的分界，刻度更粗
        origin: key !== 'calibration' && i === 0,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
      };
    });
    return { key, ticks, base, band, over, change: previewChange(key, arc, ratio) };
  }),
);

/** 硬点图标的缩放：图标按客户端的 16 像素格子画，图形宽 14 */
const hpIconScale = (RING.HP_ICON * RIM) / 14;
/** 直径算到描边外沿 */
const HP_STROKE = 0.2;
const hpDotR = (RING.HP_DOT * RIM - HP_STROKE) / 2;

const hardpointGroups = computed(() =>
  (['turret', 'launcher'] as const)
    .map((key) => ({ key, gauge: props.hardpoints?.[key] }))
    .filter((group) => group.gauge && group.gauge.total > 0)
    .map(({ key, gauge }) => {
      const layout = hardpointLayout(key);
      const dots = Array.from({ length: Math.min(gauge!.total, 8) }, (_, i) => {
        const { x, y } = point(layout.dot(i), RING.HP_DOT_R * RIM);
        return { i, x, y, used: i < gauge!.used };
      });
      return { key, icon: point(layout.icon, RING.HP_ICON_R * RIM), dots };
    }),
);

const AMMO_CELLS = 4;

/**
 * 装备格的 SVG：在“格子轴朝上”的局部坐标里画（圆心在原点，格子中点在 (0, −radius)），
 * viewBox 以格子中点为中心，按钮也以格子中点定位、绕它旋转。坐标放大 100 倍。
 */
const K = 100;
const tileArt = (() => {
  const shape = tileShape();
  const half = shape.span / 2;
  const border = 0.0048;
  const bAngle = (border / shape.radius) * (180 / Math.PI);
  const halfW = Math.max(
    shape.outer * Math.sin((half * Math.PI) / 180),
    shape.ammoOuter * Math.sin(((shape.ammoSpan / 2) * Math.PI) / 180),
  );
  const halfH = Math.max(
    shape.ammoOuter - shape.radius,
    shape.radius - shape.inner * Math.cos((half * Math.PI) / 180),
  );
  const viewBox = [-halfW, -shape.radius - halfH, 2 * halfW, 2 * halfH]
    .map((v) => (v * K).toFixed(3))
    .join(' ');
  // 四角斜角块和开启标记：形状照客户端贴图
  const marks = tileMarks(shape, K);
  // 外侧弹药小格：四段同心圆弧
  const cellGap = RING.AMMO_SEAM;
  const cellSpan = (shape.ammoSpan - cellGap * (AMMO_CELLS - 1)) / AMMO_CELLS;
  const cells = Array.from({ length: AMMO_CELLS }, (_, n) => {
    const from = -shape.ammoSpan / 2 + n * (cellSpan + cellGap);
    return annularSector(from, from + cellSpan, shape.ammoInner, shape.ammoOuter, K);
  });
  // 装备图标：比格子大，以格子中心为中心，可以超出格子
  const face = RING.TILE_ICON;
  const group = polar(RING.GROUP_TURN, RING.GROUP_R);
  return {
    viewBox,
    width: 2 * halfW,
    height: 2 * halfH,
    plate: annularSector(-half, half, shape.inner, shape.outer, K),
    fill: annularSector(
      -half + bAngle,
      half - bAngle,
      shape.inner + border,
      shape.outer - border,
      K,
    ),
    studs: marks.corners,
    // 开启 / 过热：内弧中间的梯形
    tab: marks.tab,
    cells,
    faceStyle: {
      left: `${50 - (face / (4 * halfW)) * 100}%`,
      top: `${50 - (face / (4 * halfH)) * 100}%`,
      width: `${(face / (2 * halfW)) * 100}%`,
      height: `${(face / (2 * halfH)) * 100}%`,
      right: 'auto',
      bottom: 'auto',
    },
    groupStyle: {
      left: `${50 + (group.x / (2 * halfW)) * 100}%`,
      top: `${50 + ((group.y + shape.radius) / (2 * halfH)) * 100}%`,
      width: `${(RING.GROUP / (2 * halfW)) * 100}%`,
    },
  };
})();
/** 空槽图标相对装备图标的大小 */
const emptyIconSize = `${(RING.EMPTY_ICON / RING.TILE_ICON) * 100}%`;
const RACK_ORDER: RackKind[] = ['high', 'medium', 'low', 'rig', 'subsystem', 'service'];

/** 槽位数量（含模式），给几何计算用 */
const ringCounts = computed(() => ({ ...props.counts, mode: props.modes?.length ?? 0 }));

/**
 * 子系统的数据序号 → 圆环上从上到下的位置。装配里的序号常是导入时的先后，
 * 显示按类型落位，空槽依次占剩下的位置。
 */
const subsystemSeats = computed(() => {
  const seats = new Map<number, number>();
  const free = new Set(SUBSYSTEMS.keys());
  const rest: number[] = [];
  for (let index = 0; index < props.counts.subsystem; index++) {
    const item = itemAt(props.fit, 'subsystem', index);
    const number = item && props.subsystemSlots?.get(item.type_id);
    const seat = SUBSYSTEMS.findIndex(({ slot }) => slot === number);
    if (free.delete(seat)) {
      seats.set(index, seat);
    } else {
      rest.push(index);
    }
  }
  const left = [...free];
  rest.forEach((index, n) => seats.set(index, left[n] ?? index));
  return seats;
});
const placeOf = (kind: RackKind, index: number) =>
  placeSlot(
    kind,
    kind === 'subsystem' ? (subsystemSeats.value.get(index) ?? index) : index,
    ringCounts.value,
  );

/** 占位格：高中低各画满 8 个位置，改装件 3 个。子系统只有能装的船才有格子 */
const vacantTile = (() => {
  const { span: tileSpan, inner, outer } = tileShape();
  return annularSector(-tileSpan / 2, tileSpan / 2, inner, outer, RIM);
})();
const vacantAngles = computed(() => {
  const counts = ringCounts.value;
  const angles = (['high', 'medium', 'low'] as const).flatMap((rack) => {
    const shown = new Set(slotIndexes(rack, counts[rack], props.over));
    return Array.from({ length: RING.QUADRANT_SLOTS }, (_, index) => index)
      .filter((index) => !shown.has(index))
      .map((index) => placeSlot(rack, index, counts).angle);
  });
  for (let n = counts.rig; n < 3; n++) {
    angles.push(placeSlot('rig', n, counts).angle);
  }
  return angles;
});

const MARK_ART = { high: 'radialmenu_high', medium: 'radialmenu_med', low: 'radialmenu_low' };
const rackMarks = computed(() =>
  (['high', 'medium', 'low'] as const)
    .filter((rack) => slotIndexes(rack, props.counts[rack], props.over).length > 0)
    .map((rack) => {
      const { angle, radius } = rackMarkPlacement(rack);
      const { x, y } = point(angle, radius * RIM);
      return {
        rack,
        art: clientArtUrl(MARK_ART[rack]),
        label: t(`fitting.slots.${rack === 'medium' ? 'mid' : rack}`),
        style: { left: `${pct(x)}%`, top: `${pct(y)}%`, width: `${span(RING.MARK)}%` },
      };
    }),
);

/* 触屏长按打开菜单；有的浏览器长按不发 contextmenu */
let markTimer: number | undefined;
let markHeld = false;
const cancelMarkPress = () => window.clearTimeout(markTimer);
const onMarkPress = (rack: RackKind, event: PointerEvent) => {
  markHeld = false;
  if (event.pointerType !== 'touch') {
    return;
  }
  const { clientX, clientY } = event;
  cancelMarkPress();
  markTimer = window.setTimeout(() => {
    markHeld = true;
    emit('rack-menu', rack, { clientX, clientY });
  }, 500);
};
const onMarkClick = (rack: RackKind) => {
  if (!markHeld) {
    emit('rack-filter', rack);
  }
};
const onMarkMenu = (rack: RackKind, event: MouseEvent) => {
  cancelMarkPress();
  if (!markHeld) {
    emit('rack-menu', rack, { clientX: event.clientX, clientY: event.clientY });
  }
};
onBeforeUnmount(cancelMarkPress);

/** 建筑的开关格没有四角的折角（客户端 slotpassive_structure） */
const structure = computed(() => props.counts.service > 0);

const racks = computed(() =>
  RACK_ORDER.map((kind) => {
    const frame = FRAME_RACKS.has(kind);
    const size = frame ? RING.SERVICE : tileArt.width;
    const ratio = frame ? 1 : tileArt.width / tileArt.height;
    const slots = slotIndexes(kind, props.counts[kind], props.over).map((index) => {
      const place = placeOf(kind, index);
      const { x, y } = point(place.angle, place.radius * RIM);
      const item: FitItem | undefined = itemAt(props.fit, kind, index);
      const itemName = item
        ? (props.names.get(item.type_id) ?? String(item.type_id))
        : props.emptyLabels[kind];
      const chargeName = item?.charge ? props.names.get(item.charge.type_id) : undefined;
      const state = PASSIVE_RACKS.has(kind) && item?.state === 'active' ? 'online' : item?.state;
      const lit = state === 'active' || state === 'overload';
      const load = frame || !item ? undefined : props.ammo?.get(`${kind}-${index}`);
      // 外侧四个小格按装载比例点亮（向上取整，装了一点也至少亮一格）
      const cells = load ? Math.min(AMMO_CELLS, Math.ceil(load.ratio * AMMO_CELLS - 1e-9)) : 0;
      const over = props.over?.has(`${kind}-${index}`) ?? false;
      const invalid = Boolean(item) && (props.invalid?.has(`${kind}-${index}`) ?? false);
      const loadText =
        load && chargeName ? ` ×${load.count}（${Math.round(load.ratio * 100)}%）` : '';
      return {
        index,
        item,
        group: groupOf(item),
        state: state ?? 'empty',
        invalid,
        over,
        emptyIcon: clientArtUrl(
          kind === 'subsystem'
            ? (SUBSYSTEMS[subsystemSeats.value.get(index) ?? index]?.icon ?? '')
            : EMPTY_ICON[kind],
        ),
        loadText,
        name: [
          chargeName ? `${itemName} — ${chargeName}${loadText}` : itemName,
          over ? props.overLabel : invalid ? props.invalidLabel : '',
        ]
          .filter(Boolean)
          .join(' · '),
        ammo: load !== undefined,
        cells,
        // 开启 / 过热的格子没有四角的浅灰折角
        lit,
        studs: !lit && !structure.value,
        style: {
          left: `${pct(x)}%`,
          top: `${pct(y)}%`,
          width: `${span(size)}%`,
          aspectRatio: String(ratio),
          '--turn': `${place.turn}deg`,
          '--icon-turn': `${place.iconTurn}deg`,
        },
      };
    });
    return { kind, frame, slots };
  }).filter((rack) => rack.slots.length > 0),
);

const serviceStyle = (index: number) => {
  const { angle, radius } = placeSlot('service', index, ringCounts.value);
  const { x, y } = point(angle, radius * RIM);
  return { left: `${pct(x)}%`, top: `${pct(y)}%`, width: `${span(RING.SERVICE)}%` };
};
const vacantServices = computed(() =>
  Array.from({ length: Math.max(0, RING.SERVICE_SLOTS - props.counts.service) }, (_, n) =>
    serviceStyle(props.counts.service + n),
  ),
);
/** 标题左边和第一个方格对齐 */
const serviceTitleStyle = {
  left: `${pct(50 - (((RING.SERVICE_SLOTS - 1) * RING.SERVICE_PITCH + RING.SERVICE) / 2) * RIM)}%`,
  top: `${pct(50 + RING.SERVICE_TITLE_Y * RIM)}%`,
};

/** 从上到下的顺序和图标（游戏截图）；认不出的模式排在最后 */
const MODE_ART: [Stance, string][] = [
  ['defense', 'defence'],
  ['sniper', 'target'],
  ['speed', 'speed'],
];
const modeRank = (mode: RingMode) => {
  const rank = MODE_ART.findIndex(([stance]) => stance === mode.stance);
  return rank < 0 ? MODE_ART.length : rank;
};
const modeSlots = computed(() =>
  [...(props.modes ?? [])]
    .sort((a, b) => modeRank(a) - modeRank(b))
    .map((mode, index) => {
      const place = placeSlot('mode', index, ringCounts.value);
      const { x, y } = point(place.angle, place.radius * RIM);
      return {
        typeID: mode.typeID,
        name: mode.name,
        art: clientArtUrl(MODE_ART[modeRank(mode)]?.[1] ?? 'defence'),
        current: props.fit.ship.mode === mode.typeID,
        style: { left: `${pct(x)}%`, top: `${pct(y)}%`, width: `${span(RING.MODE_D)}%` },
      };
    }),
);

const coreStyle = computed(() => {
  const { x, y } = point(180, RING.CORE_R * RIM);
  return {
    left: `${pct(x)}%`,
    top: `${pct(y)}%`,
    width: `${span(RING.SERVICE)}%`,
    aspectRatio: '1',
    '--turn': '0deg',
    '--icon-turn': '0deg',
  };
});
const coreTitle = computed(() => {
  const core = props.core;
  return core
    ? [
        core.installed ? core.name : t('fitting.structure.coreEmpty'),
        t(core.installed ? 'fitting.structure.coreRemove' : 'fitting.structure.coreInstall'),
      ].join(' · ')
    : '';
});

/* 悬停按钮：鼠标从槽位移到按钮之间有缝隙，离开后稍等再收起 */
const ACTION_GLYPHS = {
  eject: 'M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM11.5 8h-7M7 5.5 4.5 8 7 10.5',
  info: 'M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM8 7v4.5M8 4.6v.4',
  power: 'M5 3.2a6 6 0 1 0 6 0M8 1v6.5',
} as const;

interface SlotAction {
  key: string;
  title?: string;
  glyph?: keyof typeof ACTION_GLYPHS;
  /** 分隔用的武器图标 */
  icon?: string;
  href?: string;
  run?: () => void;
}

const router = useRouter();
const hovered = ref<{ kind: RackKind; index: number }>();
let hideTimer: number | undefined;
const pointerType = ref('mouse');

const keepActions = () => window.clearTimeout(hideTimer);
const showActions = (kind: RackKind, index: number) => {
  keepActions();
  hovered.value = itemAt(props.fit, kind, index) ? { kind, index } : undefined;
};
const hideActions = () => {
  keepActions();
  hideTimer = window.setTimeout(() => (hovered.value = undefined), 350);
};
onBeforeUnmount(keepActions);

let wasOpen = false;
const onSlotClick = (kind: RackKind, index: number, event: MouseEvent) => {
  // 触屏：第一下只显示按钮，不改状态
  if (pointerType.value === 'touch' && itemAt(props.fit, kind, index)) {
    const open = wasOpen;
    wasOpen = true;
    showActions(kind, index);
    if (!open) {
      return;
    }
  }
  emit('activate', kind, index, event);
};
watch(
  () => hovered.value && `${hovered.value.kind}-${hovered.value.index}`,
  () => (wasOpen = false),
);

const typeHref = (typeID: number): string | undefined =>
  router?.resolve({ name: 'types-showinfo', params: { typeid: typeID } }).href;

const actions = computed(() => {
  const slot = hovered.value;
  const item = slot && itemAt(props.fit, slot.kind, slot.index);
  if (!slot || !item || props.menuOpen || fitDrag.value) {
    return undefined;
  }
  const { angle, radius } = placeOf(slot.kind, slot.index);
  const at = point(angle, (radius - 0.14) * RIM);
  const length = Math.hypot(at.x - 50, at.y - 50) || 1;
  const list: SlotAction[] = [];
  if (item.charge) {
    const charge = item.charge.type_id;
    list.push(
      {
        key: 'unload',
        glyph: 'eject',
        title: t('fitting.window.removeCharge'),
        run: () => emit('unload', slot.kind, slot.index),
      },
      {
        key: 'charge-info',
        glyph: 'info',
        title: t('fitting.window.showInfo'),
        href: typeHref(charge),
      },
      { key: 'weapon', icon: iconUrl(item.type_id) },
    );
  }
  list.push(
    {
      key: 'unfit',
      glyph: 'eject',
      title: t('fitting.window.unfit'),
      run: () => {
        hovered.value = undefined;
        emit('unfit-slot', slot.kind, slot.index);
      },
    },
    {
      key: 'info',
      glyph: 'info',
      title: t('fitting.window.showInfo'),
      href: typeHref(item.type_id),
    },
  );
  if (slot.kind !== 'rig' && slot.kind !== 'subsystem') {
    list.push({
      key: 'power',
      glyph: 'power',
      title: props.stateTitles?.[item.state === 'offline' ? 'online' : 'offline'],
      run: () => emit('power', slot.kind, slot.index),
    });
  }
  return {
    list,
    style: {
      left: `${pct(at.x)}%`,
      top: `${pct(at.y)}%`,
      '--ux': String((50 - at.x) / length),
      '--uy': String((50 - at.y) / length),
    },
  };
});

/** 浮窗宽度上限（和 ItemTooltip 一致）加内边距；放不下时收窄，低于下限就换到另一边 */
const SLOT_TIP_WIDTH = 384;
const SLOT_TIP_MIN = 240;
const TIP_GAP = 10;
/** 浮窗的实际高度：靠近窗口下沿时往上移 */
const tipElement = ref<HTMLElement>();
const tipHeight = ref(0);
const tipObserver =
  typeof ResizeObserver === 'undefined'
    ? undefined
    : new ResizeObserver(() => (tipHeight.value = tipElement.value?.offsetHeight ?? 0));
watch(tipElement, (element, old) => {
  if (old) {
    tipObserver?.unobserve(old);
  }
  if (element) {
    tipObserver?.observe(element);
  }
});
onBeforeUnmount(() => tipObserver?.disconnect());
const tip = computed(() => {
  const slot = hovered.value;
  const item = slot && itemAt(props.fit, slot.kind, slot.index);
  if (!slot || !item || props.menuOpen || fitDrag.value) {
    return undefined;
  }
  const rect = ringElement.value
    ?.querySelector(`[data-slot-kind="${slot.kind}"][data-slot-index="${slot.index}"]`)
    ?.getBoundingClientRect();
  if (!rect) {
    return undefined;
  }
  const key = `${slot.kind}-${slot.index}`;
  const view = racks.value
    .find((rack) => rack.kind === slot.kind)
    ?.slots.find((entry) => entry.index === slot.index);
  // 悬停按钮往圆心排，浮窗放在背向圆心的一侧；那边太窄才换边
  const room = {
    left: rect.left - TIP_GAP - 8,
    right: window.innerWidth - rect.right - TIP_GAP - 8,
  };
  const { angle } = placeOf(slot.kind, slot.index);
  const outward = Math.sin((angle * Math.PI) / 180) >= 0 ? 'right' : 'left';
  const inward = outward === 'right' ? 'left' : 'right';
  const side = room[outward] >= SLOT_TIP_MIN || room[outward] >= room[inward] ? outward : inward;
  const top = Math.max(8, Math.min(rect.top, window.innerHeight - 8 - tipHeight.value));
  return {
    key,
    item,
    loadText: view?.loadText ?? '',
    invalid: view?.invalid ?? false,
    over: view?.over ?? false,
    style: {
      top: `${top}px`,
      maxWidth: `${Math.min(SLOT_TIP_WIDTH, room[side])}px`,
      ...(side === 'right'
        ? { left: `${rect.right + TIP_GAP}px` }
        : { right: `${document.documentElement.clientWidth - rect.left + TIP_GAP}px` }),
    },
  };
});

const onRingClick = (event: MouseEvent) => {
  const element = event.target as HTMLElement | null;
  if (!element?.closest('.slot, .slot-actions')) {
    hovered.value = undefined;
  }
};
</script>

<style scoped>
.ring {
  position: relative;
  width: 100%;
  max-width: 660px;
  aspect-ratio: 1;
  margin-inline: auto;
}

.ring-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.ring-model {
  position: absolute;
}

/* 拖动和滚轮要落到下面的 3D 画面上，资源弧照常响应 */
.ring-svg.has-model {
  pointer-events: none;
}

.has-model .ring-gauge {
  pointer-events: auto;
}

.ring-disc {
  transition: opacity 0.3s;
}

.is-model-ready .ring-disc {
  opacity: 0;
}

.ring-model-toggle {
  position: absolute;
  right: 13%;
  bottom: 1%;
  padding: 2px 8px;
  border: 1px solid var(--line-strong);
  background: none;
  color: var(--muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.ring-model-toggle.is-on {
  color: var(--text);
}

/* 全息圆盘的渐变 */
.disc-stop-0 {
  stop-color: #4b7391;
}

.disc-stop-1 {
  stop-color: #27465d;
}

.disc-stop-2 {
  stop-color: #203a4f;
}

.ring-ship {
  opacity: 1;
}

/* 资源弧：颜色取自游戏截图。刻度是盖在色带上的半透明白线（客户端 fittingbase_overlay），底只用来接收悬停 */
.gauge-base {
  fill: transparent;
}

.ring-gauge line {
  stroke: rgba(255, 255, 255, 0.36);
  stroke-width: 0.26;
}

.ring-gauge line.is-long {
  stroke-width: 0.32;
}

.ring-gauge line.is-origin {
  stroke-width: 0.6;
}

.gauge-band {
  stroke: none;
}

.gauge-cpu .gauge-band {
  fill: #2b5050;
}

.gauge-power .gauge-band {
  fill: #541209;
}

.gauge-calibration .gauge-band {
  fill: #3d4548;
}

/* 拖拽预览：变动的那一段用对应颜色高亮呼吸，超出总量时红色 */
.gauge-preview {
  pointer-events: none;
  animation: gauge-breathe 1.1s ease-in-out infinite;
}

.gauge-cpu .gauge-preview {
  fill: #67c3c9;
}

.gauge-power .gauge-preview {
  fill: #e06a58;
}

.gauge-calibration .gauge-preview {
  fill: #c3ced5;
}

.ring-gauge .gauge-preview.is-over {
  fill: #ff3728;
}

.gauge-tip {
  position: fixed;
  z-index: 3000;
  display: flex;
  flex-direction: column;
  width: max-content;
  padding: 8px 14px;
  font-size: 14px;
  pointer-events: none;
  translate: -50% calc(-100% - 10px);
}

.gauge-tip .is-over {
  color: #e05648;
}

/* 超出总量：只让色带呼吸闪烁，不改变颜色 */
.ring-gauge.is-over .gauge-band {
  animation: gauge-breathe 1.1s ease-in-out infinite;
}

@keyframes gauge-breathe {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ring-gauge.is-over .gauge-band {
    animation: none;
    opacity: 1;
  }
}

/* 硬点：图标浅灰；点阵已用实心、空的空心 */
.hardpoint-icon {
  fill: #c9cdd0;
}

.hardpoint-neck {
  opacity: 0.7;
}

.hardpoint-foot {
  opacity: 0.5;
}

.hardpoint-dot {
  fill: none;
  stroke: #c9cdd0;
  stroke-width: 0.2;
}

.hardpoint-dot.is-used {
  fill: #9a9da3;
  stroke: #d4d7da;
}

/* ---------- 槽位：几何见 ringGeometry.ts，颜色取自游戏截图 ---------- */
.slot {
  --plate: #575b5d;
  --fill: rgba(36, 39, 41, 0.94);
  --tab: transparent;
  position: absolute;
  padding: 0;
  border: 0;
  background: none;
  color: var(--dim);
  cursor: pointer;
  /* 装备格：外侧朝上，沿切线旋转；服务槽不转 */
  transform: translate(-50%, -50%) rotate(var(--turn));
  transition: filter 0.12s var(--ease);
}

.slot[draggable='true'] {
  cursor: grab;
}

.slot-plate {
  position: absolute;
  inset: 0;
  border: 1px solid var(--plate);
  background: var(--fill);
}

/* 装备格：SVG 扇环。按钮本身不接收点击，只有扇环底板接收，避免相邻格的包围盒互相遮挡 */
.slot.is-tile {
  pointer-events: none;
}

.slot-shape {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}

/* 空槽没有填充，也要整格都能点、能放 */
.tile-plate {
  fill: var(--plate);
  pointer-events: all;
}

.tile-fill {
  fill: var(--fill);
}

/* 被动 / 未开启：四角浅灰小块 */
.tile-stud {
  fill: #a3a5a4;
  opacity: 0.85;
}

/* 开启 / 过热：内弧中间的小块 */
.tile-tab {
  fill: var(--tab);
}

/* 外侧的弹药小格：深色 + 灰色细边，已装载的格子白色 */
.tile-cell {
  fill: #0e1215;
  stroke: #5d6266;
  stroke-width: 0.25;
}

.tile-cell.is-loaded {
  fill: #e9ecee;
  stroke: none;
}

/* 图标始终正立（抵消格子的旋转） */
.slot-face {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  transform: rotate(var(--icon-turn));
  pointer-events: none;
}

/* 开启：亮绿描边 + 深绿底 + 内沿绿色小梯形 */
.slot.is-active {
  --plate: var(--state-active);
  --fill: rgba(31, 48, 24, 0.96);
  --tab: var(--state-active);
}

/* 过热：红色 */
.slot.is-overload {
  --plate: var(--state-overload);
  --fill: rgba(74, 21, 18, 0.96);
  --tab: var(--state-overload);
}

/* 无效（没有随机属性值的深渊装备）：橙色底板 + 虚线边 + 斜纹 + 左下角警告角标，与过热的红色区分 */
.slot.is-invalid {
  --plate: var(--state-invalid);
  --fill: rgba(70, 28, 10, 0.96);
}

.slot.is-invalid .slot-icon {
  opacity: 0.55;
  filter: grayscale(0.7);
}

.slot.is-invalid .tile-plate {
  stroke-dasharray: 3 2;
}

/* 左下角的圆形感叹号，位置和形状照客户端 */
.slot-invalid {
  position: absolute;
  bottom: 2px;
  left: 0;
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  border: 1px solid #fff;
  border-radius: 50%;
  background: var(--state-invalid);
  color: #fff;
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
  line-height: 1;
  transform: rotate(var(--icon-turn, 0deg));
  pointer-events: none;
}

/* 超载装备比优化后的顺序早烧毁的百分比 */
.slot-heat {
  position: absolute;
  bottom: 0;
  left: 50%;
  padding: 1px 3px;
  border-radius: 3px;
  background: rgba(10, 14, 18, 0.88);
  color: var(--warn);
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
  line-height: 1.1;
  white-space: nowrap;
  transform: translateX(-50%) rotate(var(--icon-turn, 0deg));
  pointer-events: none;
}

/* 有组号时让到另一角 */
.slot-group ~ .slot-heat {
  right: 0;
  left: auto;
  transform: rotate(var(--icon-turn, 0deg));
}

/* 下线：底板几乎透明，图标暗淡 */
.slot.is-offline {
  --plate: rgba(255, 255, 255, 0.14);
  --fill: rgba(20, 24, 27, 0.55);
}

.slot.is-offline .slot-icon {
  opacity: 0.35;
  filter: grayscale(0.6);
}

.slot.is-offline .tile-stud {
  opacity: 0.3;
}

/* 空槽：和游戏一样只有细边框和槽位图标，透出后面的画面 */
.slot.is-empty {
  --plate: #343c41;
  --fill: rgba(255, 255, 255, 0.04);
}

.slot.is-empty .tile-plate {
  fill: none;
  stroke: rgba(255, 255, 255, 0.3);
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
}

.slot.is-empty .tile-stud {
  display: none;
}

/* 拖动经过能放的槽位：细边稍亮、格子里微微发亮，不加颜色和光晕 */
.slot.is-dragover .slot-plate {
  border-color: rgba(255, 255, 255, 0.6);
  background: rgba(255, 255, 255, 0.12);
}

.slot.is-dragover .tile-plate {
  stroke: rgba(255, 255, 255, 0.6);
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
}

.slot.is-empty.is-dragover .tile-fill {
  fill: rgba(255, 255, 255, 0.12);
}

.slot.is-dragover .slot-icon {
  filter: brightness(1.15);
}

/* 没有对应槽位的装备（缺子系统）：图标染成暗红，格子只剩淡淡的边；开启的保留绿框 */
.slot.is-over .slot-icon {
  opacity: 0.75;
  filter: grayscale(1) brightness(0.28) sepia(1) hue-rotate(-45deg) saturate(6);
}

.slot.is-over.is-online,
.slot.is-over.is-offline {
  --plate: rgba(255, 255, 255, 0.14);
  --fill: rgba(20, 24, 27, 0.45);
}

.slot.is-over.is-active {
  --fill: rgba(40, 72, 32, 0.8);
}

.slot.is-over .tile-stud {
  opacity: 0.3;
}

/* 建筑在线、未开启的装备：和空槽一样只有细边 */
.slot.is-structure.is-tile.is-online {
  --fill: rgba(8, 12, 14, 0.45);
}

.slot.is-structure.is-tile.is-online .tile-plate {
  fill: none;
  stroke: rgba(255, 255, 255, 0.3);
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
}

/* 建筑服务槽和量子核心：不旋转的方格，细边 */
.slot.is-frame {
  --plate: rgba(255, 255, 255, 0.32);
  --fill: rgba(8, 11, 13, 0.6);
  transform: translate(-50%, -50%);
}

.slot.is-frame .slot-face {
  inset: -4.5%;
}

.ring-service-vacant {
  position: absolute;
  aspect-ratio: 1;
  border: 1px solid rgba(255, 255, 255, 0.045);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.ring-service-title {
  position: absolute;
  color: var(--text);
  font-size: 14px;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
}

/* 服务槽排在圆环下面，给它留出高度（圆环最宽 660px） */
.ring.has-services {
  margin-bottom: min(10%, 66px);
}

/* 小圆环上原来的位置会压到服务槽 */
.has-services .ring-model-toggle {
  right: 2%;
  bottom: 3%;
}

.ring-rack-mark {
  position: absolute;
  aspect-ratio: 1;
  padding: 0;
  border: 0;
  background: transparent;
  transform: translate(-50%, -50%);
  cursor: pointer;
  touch-action: manipulation;
  -webkit-touch-callout: none;
}

.ring-rack-mark img {
  display: block;
  width: 100%;
  height: 100%;
}

/* 记号本身小，点击范围往外扩一圈 */
.ring-rack-mark::before {
  position: absolute;
  inset: -6px;
  content: '';
}

.ring-vacant {
  fill: rgba(0, 0, 0, 0.1);
  stroke: rgba(190, 215, 235, 0.09);
  stroke-width: 0.2;
  pointer-events: none;
}

.ring-edge {
  pointer-events: none;
}

/* 装不上的原因写在圆环中下方（位置取自游戏截图） */
.ring-blocked {
  position: absolute;
  top: 77%;
  left: 50%;
  z-index: 3;
  width: 52%;
  margin: 0;
  color: #f2f6f8;
  font-size: var(--t-lg);
  text-align: center;
  text-shadow:
    0 0 4px #000,
    0 0 2px #000;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.slot-tip {
  position: fixed;
  z-index: 2000;
  max-height: calc(100vh - 16px);
  padding: 10px 12px;
  overflow: hidden;
  pointer-events: none;
}

.slot-actions {
  --step: 30px;
  position: absolute;
  width: 0;
  height: 0;
  z-index: 3;
}

.slot-action {
  position: absolute;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(8, 10, 12, 0.72);
  color: #dfe7ec;
  cursor: pointer;
  transform: translate(-50%, -50%)
    translate(calc(var(--ux) * var(--i) * var(--step)), calc(var(--uy) * var(--i) * var(--step)));
}

.slot-action:hover {
  background: rgba(40, 52, 62, 0.95);
  color: #fff;
}

.slot-action svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
}

.slot-action.is-label {
  cursor: default;
  background: none;
  pointer-events: none;
}

.slot-action img {
  width: 22px;
  height: 22px;
}

@media (pointer: coarse) {
  .slot-actions {
    --step: 38px;
  }

  .slot-action {
    width: 36px;
    height: 36px;
  }
}

.slot-group {
  position: absolute;
  height: auto;
  transform: translate(-50%, -50%) rotate(var(--icon-turn));
  pointer-events: none;
}

.ring-rack-mark:hover img,
.ring-rack-mark:focus-visible img {
  filter: brightness(1.6);
}

.slot:hover,
.slot:focus-visible {
  filter: brightness(1.2);
  outline: none;
}

.slot.is-target {
  filter: drop-shadow(0 0 3px #d7a34a) drop-shadow(0 0 1px #d7a34a);
}

.slot-icon {
  position: relative;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}

/* 预览：装上后的样子，比真的装着淡 */
.slot-icon.is-ghost {
  opacity: 0.6;
}

.slot-empty-icon {
  position: relative;
  width: v-bind(emptyIconSize);
  height: v-bind(emptyIconSize);
  object-fit: contain;
  /* 空槽图标跟着格子转（装备图标保持正立） */
  transform: rotate(calc(-1 * var(--icon-turn, 0deg)));
  pointer-events: none;
}

/* 子系统的空槽图标顶边朝圆心，其他槽位的朝外 */
.slot-empty-icon.is-inward {
  transform: rotate(calc(180deg - var(--icon-turn, 0deg)));
}

.slot-glyph {
  position: relative;
  font-size: clamp(var(--t-xs), 1.4vw, var(--t-md));
  letter-spacing: 0.04em;
  opacity: 0.45;
}

.heat-stop-0 {
  stop-color: #ff9a86;
  stop-opacity: 0.45;
}

.heat-stop-1 {
  stop-color: #ff9a86;
  stop-opacity: 0;
}

.hatch-line {
  fill: var(--state-invalid);
  opacity: 0.7;
}

.slot-mutated {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warn);
}

/* T3 驱逐舰模式：客户端的圆形按钮底和图标，当前模式垫一层青色光 */
.slot-mode {
  position: absolute;
  aspect-ratio: 1;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: v-bind(modeBase) center / 100% 100% no-repeat;
  cursor: pointer;
  transform: translate(-50%, -50%);
}

.slot-mode img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.slot-mode-glow {
  position: absolute;
  inset: 0;
  background: rgba(103, 180, 200, 0.5);
  mask: v-bind(modeGlow) center / 100% 100% no-repeat;
}

.slot-mode:hover,
.slot-mode:focus-visible {
  filter: brightness(1.2);
  outline: none;
}
</style>
