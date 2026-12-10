<script setup lang="ts">
/**
 * 仿游戏「工业」窗口的主视图。
 *
 * 画法规律（量自游戏截图，坐标是窗口内 stage 坐标，原点在舞台左上角）：
 * - 左侧材料按固定槽位分行，行内每格 56px、间距 4px、数量标签 16px；空行不出现；
 *   第一行和最后一行吃掉剩余高度，中间行只占内容高度；节点 y = 该行内容的垂直中心。
 * - 节点落在半径 248 的外圈上（x = cx - sqrt(R² - dy²)）；节点到内圈（半径 176）的连线：
 *   离中心水平线近的走水平线，远的走 45° 斜线；被连到的内圈弧段高亮。
 * - 任务环：半径 80 的粗圈表示 任务流程数 / 最大流程数 的进度（制造橙色、科学蓝色），顶部有刻度。
 * - 右侧：设施、输入位置、产出、输出位置、时长与费用。
 * 所有位置都由下面的常量和行布局算法计算，不是逐元素硬编码。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import PriceText from '@/components/Price/PriceText.vue';
import TypeImage from '@/components/Type/TypeImage.vue';
import TypeLabel from '@/components/Type/TypeLabel.vue';
import TypeRender from '@/components/Type/TypeRender.vue';
import { getImageUrl } from '@/core/images';
import IndustryActivityBar, { type ActivityKey, type IndustryActivity } from './IndustryActivityBar.vue';
import { formatCompactQuantity } from './format';

export interface SchematicTile {
  typeID: number;
  quantity: number;
  name?: string;
  unitPrice?: number;
  volume?: number;
  /** 空槽位（例如还没选解码器） */
  placeholder?: boolean;
  /** 蓝图格：用蓝图 / 蓝图副本的图标（普通图标会显示成感叹号） */
  blueprint?: 'bp' | 'bpc';
  /** 可点击的槽位（例如选解码器）：点击时发出 pick-tile，action 说明要选什么 */
  action?: string;
}

export type RowIcon =
  'items' | 'minerals' | 'planetary' | 'components' | 'datacores' | 'optional' | 'blueprint';

export interface SchematicRow {
  key: string;
  icon: RowIcon;
  /** 悬停提示里的分组名 */
  label: string;
  tiles: SchematicTile[];
  /** 是否吃掉剩余高度（第一行和最后一行） */
  flex: boolean;
}

export interface SchematicOutcome {
  typeID: number;
  name: string;
  probability?: number;
  /** 产物是物品而不是蓝图（反应）：用物品图标 */
  isItem?: boolean;
}

// 布尔属性不传时 Vue 会当成 false：产出条默认显示
const props = withDefaults(
  defineProps<{
    activity: IndustryActivity;
    title: string;
    rows: SchematicRow[];
    blueprintTypeID?: number;
    runs: number;
    maxRuns: number;
    maxRunsLabel: string;
    /** 环下方“任务流程数”的标签（研究改成等级数）；默认任务流程数 */
    runsLabel?: string;
    me: number;
    te: number;
    facilityName: string;
    facilityTypeID: number;
    product: {
      typeID?: number;
      name: string;
      quantity: number;
      isShip: boolean;
      unitPrice?: number;
      volume?: number;
    };
    /** 发明：可选产物与当前选择（-1 = 未选择） */
    outcomes?: SchematicOutcome[];
    outcomeIndex?: number;
    probability?: number;
    outcomeRuns?: number;
    outcomeMe?: number;
    outcomeTe?: number;
    durationText: string;
    cost: number | undefined;
    available: Record<ActivityKey, boolean>;
    jobsUsed?: number;
    jobsMax?: number;
    systemName?: string;
    /** 输入 / 输出位置、付款人处显示的当前设置（点击跳到“设施”页签修改） */
    inputLabel?: string;
    outputLabel?: string;
    payerLabel?: string;
    canStart?: boolean;
    /** 这个活动没有“流程数”（研究、发明、逆向）：不画环里的流程数 */
    hideRuns?: boolean;
    /** 这个活动没有 ME / TE 输入：不画环右侧的两个微调框 */
    hideBonus?: boolean;
    /** 产出面板底部的 ME / 流程 / TE 条（反应没有） */
    outcomeStats?: boolean;
    /** 研究：产出条里显示“起点 → 目标”的 ME / TE */
    outcomeFromMe?: number;
    outcomeFromTe?: number;
    /** 产出条中间那格的名字和数值（默认“流程数”） */
    outcomeRunsLabel?: string;
    /** 产出名下右侧的补充信息（发明的期望成本、研究的任务数） */
    outcomeExtra?: { label: string; cost?: number; value?: string }[];
  }>(),
  { outcomeStats: true },
);

const emit = defineEmits<{
  'update:runs': [value: number];
  'update:me': [value: number];
  'update:te': [value: number];
  'select-outcome': [index: number];
  'select-activity': [activity: ActivityKey];
  'open-facilities': [];
  'open-blueprints': [];
  'pick-tile': [payload: { rowKey: string; action: string }];
  start: [];
  appraise: [items: { typeID?: number; name: string; quantity: number }[]];
}>();
const i18n = useI18n();

// ---- 常量（都量自截图）----
const STAGE_W = 1200;
const STAGE_MIN_H = 496;
const TILE = 56;
const STEP = 60; // 格子横向间距 56 + 4
const LINE_H = 75; // 格子 + 3px 间隙 + 标签
const LINE_PITCH = 90; // 同一行内换行的间距
const TILES_X = 48;
const PER_LINE = 4;
const ROW_PAD = 2;
const SEP = 6;
const CX = 601;
const R_RING = 80; // 粗圈
const R_IN = 176; // 内圈弧线
const R_NODE = 248; // 节点所在的外圈
const NODE_R = 19;
const MARKER_R = 123;
const PANEL_X = 790;

// ---- 缩放 ----
const wrap = ref<HTMLElement>();
const scale = ref(1);
/** 容器宽度；宽于设计宽度时舞台向右延展（右侧面板贴右边），不再留白 */
const wrapWidth = ref(STAGE_W);
const stageW = computed(() => Math.max(STAGE_W, wrapWidth.value));
const dx = computed(() => stageW.value - STAGE_W);
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (!wrap.value || typeof ResizeObserver === 'undefined') {
    return;
  }
  observer = new ResizeObserver(([entry]) => {
    const width = entry?.contentRect.width ?? STAGE_W;
    wrapWidth.value = width;
    scale.value = Math.min(1, width / STAGE_W);
  });
  observer.observe(wrap.value);
});
onBeforeUnmount(() => observer?.disconnect());

// ---- 行布局 ----
interface PlacedRow {
  row: SchematicRow;
  top: number;
  height: number;
  contentTop: number;
  lines: number;
  nodeY: number;
  nodeX: number;
}

const contentHeight = (lines: number) => lines * LINE_H + (lines - 1) * (LINE_PITCH - LINE_H);

const layout = computed(() => {
  const present = props.rows.filter((row) => row.tiles.length > 0);
  const mins = present.map((row) => contentHeight(Math.ceil(row.tiles.length / PER_LINE)) + ROW_PAD * 2);
  const needed = mins.reduce((sum, value) => sum + value, 0) + Math.max(0, present.length - 1) * SEP;
  const height = Math.max(STAGE_MIN_H, needed);
  const free = height - needed;
  const flexRows = present.filter((row) => row.flex);
  const receivers = flexRows.length > 0 ? flexRows : present;
  const bonus = receivers.length > 0 ? free / receivers.length : 0;
  const cy = height / 2;

  let y = 0;
  const placed: PlacedRow[] = present.map((row, index) => {
    const lines = Math.ceil(row.tiles.length / PER_LINE);
    const rowHeight = mins[index]! + (receivers.includes(row) ? bonus : 0);
    const content = contentHeight(lines);
    const contentTop = y + (rowHeight - content) / 2;
    const nodeY = contentTop + content / 2;
    const dy = nodeY - cy;
    const nodeX = CX - Math.sqrt(Math.max(0, R_NODE * R_NODE - dy * dy));
    const result = { row, top: y, height: rowHeight, contentTop, lines, nodeY, nodeX };
    y += rowHeight + SEP;
    return result;
  });
  return { height, cy, placed };
});

const stageH = computed(() => layout.value.height);
const CY = computed(() => layout.value.cy);

const isScience = computed(() => props.activity !== 'manufacturing');

/** 节点到内圈的落点：靠近水平线的走水平，其余走 45° 斜线 */
const contactPoint = (nodeX: number, nodeY: number) => {
  const cy = CY.value;
  const dy = nodeY - cy;
  if (Math.abs(dy) < R_IN * 0.55) {
    return { x: CX - Math.sqrt(R_IN * R_IN - dy * dy), y: nodeY, diagonal: false };
  }
  const dirX = Math.SQRT1_2;
  const dirY = dy < 0 ? Math.SQRT1_2 : -Math.SQRT1_2;
  // 解 |node + d*s - center| = R_IN
  const ox = nodeX - CX;
  const oy = nodeY - cy;
  const b = ox * dirX + oy * dirY;
  const c = ox * ox + oy * oy - R_IN * R_IN;
  const s = -b - Math.sqrt(Math.max(0, b * b - c));
  const sFar = -b + Math.sqrt(Math.max(0, b * b - c));
  const pick = s > 0 ? s : sFar;
  return { x: nodeX + dirX * pick, y: nodeY + dirY * pick, diagonal: true };
};

const geometry = computed(() => {
  const lines: string[] = [];
  const contacts: { x: number; y: number }[] = [];
  const cy = CY.value;

  for (const placed of layout.value.placed) {
    const count = placed.row.tiles.length;
    const rowLines = placed.lines;
    const rowRight = (index: number) =>
      TILES_X + Math.min(PER_LINE, count - PER_LINE * index) * STEP - (STEP - TILE);
    const lineY = (index: number) => placed.contentTop + index * LINE_PITCH + LINE_H / 2;

    if (rowLines === 1) {
      lines.push(`M${rowRight(0) + 2} ${placed.nodeY} H${placed.nodeX - NODE_R}`);
    } else {
      const elbow = rowRight(0) + 8;
      for (let index = 0; index < rowLines; index += 1) {
        lines.push(`M${rowRight(index) + 2} ${lineY(index)} H${elbow}`);
      }
      lines.push(`M${elbow} ${lineY(0)} V${lineY(rowLines - 1)}`);
      lines.push(`M${elbow} ${placed.nodeY} H${placed.nodeX - NODE_R}`);
    }

    const contact = contactPoint(placed.nodeX, placed.nodeY);
    contacts.push(contact);
    const start = contact.diagonal
      ? {
          x: placed.nodeX + (contact.x - placed.nodeX > 0 ? NODE_R * Math.SQRT1_2 : 0),
          y: placed.nodeY + (contact.y - placed.nodeY) / Math.abs(contact.y - placed.nodeY || 1) * NODE_R * Math.SQRT1_2,
        }
      : { x: placed.nodeX + NODE_R, y: placed.nodeY };
    lines.push(`M${start.x} ${start.y} L${contact.x} ${contact.y}`);
  }

  // 内圈 → 标记，标记 → 图标，图标 → 右侧面板
  lines.push(`M${CX - R_IN} ${cy} H${CX - MARKER_R - NODE_R}`);
  lines.push(`M${CX - MARKER_R + NODE_R} ${cy} H${CX - 50}`);
  lines.push(`M${CX + 50} ${cy} H${PANEL_X + dx.value}`);

  let arc = '';
  if (contacts.length > 0) {
    const sorted = [...contacts].sort((a, b) => a.y - b.y);
    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    if (first !== last) {
      arc = `M${first.x} ${first.y} A${R_IN} ${R_IN} 0 0 0 ${last.x} ${last.y}`;
    }
  }
  return { lines, arc };
});

/** 粗圈进度：任务流程数 / 最大流程数 */
const progress = computed(() => {
  const fraction = props.maxRuns > 0 ? Math.min(1, Math.max(0, props.runs / props.maxRuns)) : 0;
  const circumference = 2 * Math.PI * R_RING;
  return { dash: `${circumference * fraction} ${circumference}`, circumference };
});

const spokes = computed(() =>
  Array.from({ length: 12 }, (_, index) => {
    const angle = ((15 + index * 30) * Math.PI) / 180;
    return {
      x1: CX + Math.cos(angle) * R_RING,
      y1: CY.value + Math.sin(angle) * R_RING,
      x2: CX + Math.cos(angle) * R_IN,
      y2: CY.value + Math.sin(angle) * R_IN,
    };
  }),
);

const iconUrl = (typeID: number | undefined, variation: 'bp' | 'bpc' | 'icon') => {
  if (!typeID) {
    return '';
  }
  try {
    return getImageUrl({ id: typeID, variation, category: 'types', size: 128 });
  } catch {
    return '';
  }
};

const blueprintIcon = computed(() => iconUrl(props.blueprintTypeID, 'bp'));

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

// ---- ME / TE 微调框 ----
const stepValue = (kind: 'me' | 'te', delta: number) => {
  const max = kind === 'me' ? 10 : 20;
  const current = kind === 'me' ? props.me : props.te;
  const next = clamp(current + delta, 0, max);
  if (kind === 'me') {
    emit('update:me', next);
  } else {
    emit('update:te', next);
  }
};

const onRunsStep = (delta: number) => emit('update:runs', clamp(props.runs + delta, 1, Math.max(1, props.maxRuns)));

// ---- 悬停统计提示框 ----
interface TipItem {
  typeID: number;
  name: string;
  need: number;
  have: number;
}
interface TipGroup {
  label: string;
  icon: RowIcon | 'outcome';
  items: TipItem[];
}

const hovered = ref<{ key: string; x: number; y: number }>();

const tipFor = (key: string) => {
  const groups: TipGroup[] = [];
  let price = 0;
  let volume = 0;
  const addTile = (tile: SchematicTile) => {
    price += (tile.unitPrice ?? 0) * tile.quantity;
    volume += (tile.volume ?? 0) * tile.quantity;
  };

  if (key === 'product') {
    const product = props.product;
    groups.push({
      label: i18n.t('industry.outcome'),
      icon: 'outcome',
      items: [{ typeID: product.typeID ?? 0, name: product.name, need: product.quantity, have: product.quantity }],
    });
    price = (product.unitPrice ?? 0) * product.quantity;
    volume = (product.volume ?? 0) * product.quantity;
    return { groups, price, volume };
  }

  for (const placed of layout.value.placed) {
    if (key !== 'all' && placed.row.key !== key) {
      continue;
    }
    const tiles = placed.row.tiles.filter((tile) => !tile.placeholder);
    if (tiles.length === 0) {
      continue;
    }
    groups.push({
      label: placed.row.label,
      icon: placed.row.icon,
      items: tiles.map((tile) => ({
        typeID: tile.typeID,
        name: tile.name ?? String(tile.typeID),
        need: tile.quantity,
        // 工具不读库存，已有数量固定为 0
        have: 0,
      })),
    });
    tiles.forEach(addTile);
  }
  return { groups, price, volume };
};

const tip = computed(() => (hovered.value ? tipFor(hovered.value.key) : undefined));

const tipStyle = computed(() => {
  if (!hovered.value || !tip.value) {
    return {};
  }
  const rows = tip.value.groups.reduce((sum, group) => sum + group.items.length + 1, 0);
  const height = rows * 28 + 84;
  const above = hovered.value.y - NODE_R - 12 - height > -60;
  const left = clamp(hovered.value.x - 60, 4, stageW.value - 580);
  return {
    left: `${left}px`,
    top: above ? `${hovered.value.y - NODE_R - 12 - height}px` : `${hovered.value.y + NODE_R + 12}px`,
    '--caret-x': `${hovered.value.x - left - 7}px`,
    '--caret-below': above ? '0' : '1',
  } as Record<string, string>;
});

const showTip = (key: string, x: number, y: number) => {
  cancelTipHide();
  hovered.value = { key, x, y };
};
let tipHideTimer: number | undefined;
const cancelTipHide = () => {
  if (tipHideTimer !== undefined) {
    window.clearTimeout(tipHideTimer);
    tipHideTimer = undefined;
  }
};

/** 点击节点把提示框固定住（触屏没有悬停）；再点一次或点提示框的 ✕ 取消 */
const pinned = ref(false);
const pinTip = (key: string, x: number, y: number) => {
  if (pinned.value && hovered.value?.key === key) {
    pinned.value = false;
    hovered.value = undefined;
    return;
  }
  cancelTipHide();
  hovered.value = { key, x, y };
  pinned.value = true;
};
const closeTip = () => {
  pinned.value = false;
  hovered.value = undefined;
};
const hideTipLater = () => {
  if (pinned.value) return;
  cancelTipHide();
  tipHideTimer = window.setTimeout(() => {
    tipHideTimer = undefined;
    hovered.value = undefined;
  }, 180);
};

const tipItems = computed(() => {
  const grouped = new Map<string, { typeID?: number; name: string; quantity: number }>();
  for (const group of tip.value?.groups ?? []) {
    for (const item of group.items) {
      const key = `${item.typeID}:${item.name}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.quantity += item.need;
      } else {
        grouped.set(key, { typeID: item.typeID || undefined, name: item.name, quantity: item.need });
      }
    }
  }
  return [...grouped.values()];
});

const fmtVolume = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });

// ---- 产物 ----
const outcomePicker = ref(false);
const probabilityText = computed(() =>
  props.probability === undefined ? '' : `${(props.probability * 100).toFixed(1)}%`,
);
const selectedOutcome = computed(() =>
  props.outcomes && props.outcomeIndex !== undefined ? props.outcomes[props.outcomeIndex] : undefined,
);
const outcomeTitle = computed(() =>
  selectedOutcome.value?.name ?? i18n.t('industry.noOutcome'),
);

const pickOutcome = (index: number) => {
  outcomePicker.value = false;
  emit('select-outcome', index);
};

const barWidth = (value: number, max: number) => `${clamp((value / max) * 100, 0, 100)}%`;
</script>

<template>
  <div class="isc" :class="{ 'is-science': isScience }">
    <div ref="wrap" class="isc-wrap" :style="{ height: `${(stageH + 48) * scale}px` }">
      <div class="isc-stage" :style="{ width: `${stageW}px`, height: `${stageH + 48}px`, '--iab-w': `${stageW}px`, transform: `scale(${scale})` }">
        <div class="isc-bp-title"><span class="isc-gear">⚙</span>{{ title }}</div>

        <svg class="isc-svg" :viewBox="`0 0 ${stageW} ${stageH}`" :width="stageW" :height="stageH">
          <!-- 行分隔带 -->
          <g class="isc-sep">
            <template v-for="(placed, index) in layout.placed" :key="placed.row.key">
              <g v-if="index > 0">
                <rect x="0" :y="placed.top - SEP" width="365" :height="SEP" />
                <rect class="isc-sep-dot" x="0" :y="placed.top - SEP / 2 - 0.5" width="3" height="1" />
                <rect class="isc-sep-dot" x="362" :y="placed.top - SEP / 2 - 0.5" width="3" height="1" />
              </g>
            </template>
          </g>

          <!-- 行图标 -->
          <g class="isc-rowicon">
            <g
              v-for="placed in layout.placed"
              :key="placed.row.key"
              :transform="`translate(22 ${placed.nodeY})`"
            >
              <path v-if="placed.row.icon === 'items' || placed.row.icon === 'optional'" d="M-11 -9 L-3 1 L-6 4 L-14 -6 Z M11 -9 L3 1 L6 4 L14 -6 Z M-5 3 L-9 14 L-4 15 L0 5 L4 15 L9 14 L5 3 Z" />
              <path v-else-if="placed.row.icon === 'minerals'" d="M-12 11 L-14 -1 L-7 -11 L0 -1 L-2 11 Z M2 13 L4 1 L10 7 L9 14 Z M-2 -4 L2 -12 L5 -2 Z" />
              <path v-else-if="placed.row.icon === 'planetary'" d="M0 -10 A10 10 0 1 0 0.1 -10 Z M-15 4 Q0 -4 15 -8 Q0 0 -15 4 Z" />
              <path v-else-if="placed.row.icon === 'datacores'" d="M0 -11 A11 11 0 1 0 0.1 -11 Z" />
              <path
                v-else-if="placed.row.icon === 'blueprint'"
                d="M-9 -12 H5 L11 -6 V12 H-9 Z M-5 -3 H7 M-5 2 H7 M-5 7 H3"
              />
              <path v-else d="M-6 -11 H6 V-7 H-6 Z M-9 -5 H9 V12 H-9 Z" />
            </g>
          </g>

          <!-- 任务环 -->
          <g class="isc-ring">
            <circle class="isc-band" :cx="CX" :cy="CY" :r="(233 + 243) / 2" :stroke-width="10" />
            <circle class="isc-hair" :cx="CX" :cy="CY" r="246" />
            <circle class="isc-mid-band" :cx="CX" :cy="CY" r="205" stroke-width="56" />
            <circle class="isc-faint" :cx="CX" :cy="CY" :r="R_IN" />
            <circle class="isc-faint" :cx="CX" :cy="CY" r="116" />
            <line v-for="(spoke, index) in spokes" :key="index" class="isc-spoke" v-bind="spoke" />
            <circle class="isc-bold-outline" :cx="CX" :cy="CY" :r="R_RING" />
            <circle class="isc-bold-dim" :cx="CX" :cy="CY" :r="R_RING" />
            <circle
              class="isc-bold"
              :cx="CX"
              :cy="CY"
              :r="R_RING"
              :stroke-dasharray="progress.dash"
              :transform="`rotate(-90 ${CX} ${CY})`"
            />
            <path class="isc-tick" :d="`M${CX} ${CY - R_RING - 14} V${CY - R_RING - 4} h6`" />
          </g>

          <g class="isc-arc"><path v-if="geometry.arc" :d="geometry.arc" /></g>
          <g class="isc-lines">
            <path v-for="(path, index) in geometry.lines" :key="index" class="isc-line-base" :d="path" />
            <path v-for="(path, index) in geometry.lines" :key="`d${index}`" class="isc-line-dash" :d="path" />
          </g>

          <!-- 底部输出槽 -->
          <g
            class="isc-slot is-action"
            role="button"
            tabindex="0"
            :aria-label="i18n.t('industry.openBlueprints')"
            :transform="`translate(${CX - 40} ${CY + 186})`"
            @click="emit('open-blueprints')"
            @keydown.enter="emit('open-blueprints')"
          >
            <title>{{ i18n.t('industry.openBlueprints') }}</title>
            <rect class="isc-slot-hit" x="0" y="0" width="80" height="53" fill="transparent" />
            <path class="isc-slot-corner" d="M0 8 V0 H8 M72 0 H80 V8 M80 45 V53 H72 M8 53 H0 V45" />
            <path class="isc-slot-paren" d="M10 14 V39 M6 14 H10 M6 39 H10 M70 14 V39 M70 14 H74 M70 39 H74" />
            <rect class="isc-slot-icon" x="29" y="12" width="22" height="28" rx="3" />
          </g>
        </svg>

        <!-- 材料格 -->
        <template v-for="placed in layout.placed" :key="placed.row.key">
          <div
            v-for="(tile, index) in placed.row.tiles"
            :key="`${tile.typeID}-${index}`"
            class="isc-tile"
            :class="{ 'is-placeholder': tile.placeholder, 'is-action': tile.action }"
            :title="tile.name"
            :role="tile.action ? 'button' : undefined"
            :tabindex="tile.action ? 0 : undefined"
            @click="
              tile.action && emit('pick-tile', { rowKey: placed.row.key, action: tile.action })
            "
            @keydown.enter="
              tile.action && emit('pick-tile', { rowKey: placed.row.key, action: tile.action })
            "
            :style="{
              left: `${TILES_X + (index % PER_LINE) * STEP}px`,
              top: `${placed.contentTop + Math.floor(index / PER_LINE) * LINE_PITCH}px`,
            }"
          >
            <div class="isc-tile-icon">
              <img
                v-if="!tile.placeholder && tile.blueprint"
                :src="iconUrl(tile.typeID, tile.blueprint)"
                alt=""
              />
              <TypeImage v-else-if="!tile.placeholder" :typeid="tile.typeID" />
              <i v-else-if="tile.action" class="isc-tile-plus">+</i>
            </div>
            <div class="isc-tile-qty">{{ tile.placeholder ? '' : formatCompactQuantity(tile.quantity) }}</div>
          </div>
        </template>

        <!-- 节点（悬停显示该节点下全部材料的统计） -->
        <svg class="isc-svg isc-nodes" :viewBox="`0 0 ${stageW} ${stageH}`" :width="stageW" :height="stageH">
          <g
            v-for="placed in layout.placed"
            :key="placed.row.key"
            class="isc-node"
            @mouseenter="showTip(placed.row.key, placed.nodeX, placed.nodeY)"
            @mouseleave="hideTipLater"
            @click="pinTip(placed.row.key, placed.nodeX, placed.nodeY)"
          >
            <circle class="isc-node-hit" :cx="placed.nodeX" :cy="placed.nodeY" :r="NODE_R + 4" />
            <circle class="isc-node-bg" :cx="placed.nodeX" :cy="placed.nodeY" :r="NODE_R - 3" />
            <circle class="isc-node-ring" :cx="placed.nodeX" :cy="placed.nodeY" :r="NODE_R - 3" />
            <path
              class="isc-node-chevron"
              :d="`M${placed.nodeX - 3} ${placed.nodeY - 8} L${placed.nodeX + 4} ${placed.nodeY} L${placed.nodeX - 3} ${placed.nodeY + 8}`"
            />
          </g>
          <g
            class="isc-node is-marker"
            @mouseenter="showTip('all', CX - MARKER_R, CY)"
            @mouseleave="hideTipLater"
            @click="pinTip('all', CX - MARKER_R, CY)"
          >
            <circle class="isc-node-hit" :cx="CX - MARKER_R" :cy="CY" :r="NODE_R + 4" />
            <circle class="isc-node-bg" :cx="CX - MARKER_R" :cy="CY" :r="NODE_R - 3" />
            <circle class="isc-node-ring" :cx="CX - MARKER_R" :cy="CY" :r="NODE_R - 3" />
            <path class="isc-marker-slash" :d="`M${CX - MARKER_R - 8} ${CY + 8} L${CX - MARKER_R + 8} ${CY - 8}`" />
          </g>
        </svg>

        <!-- 圆环内文字 / 控件 -->
        <div v-if="!hideRuns" class="isc-ring-label" :style="{ left: `${CX}px`, top: `${CY - 133}px` }">
          <span>{{ maxRunsLabel }}</span>
          <b class="num">{{ maxRuns }}</b>
        </div>
        <div
          class="isc-center-icon"
          :style="{ left: `${CX}px`, top: `${CY}px` }"
          @mouseenter="showTip('product', CX, CY - 40)"
          @mouseleave="hideTipLater"
        >
          <i class="isc-corner is-tl" /><i class="isc-corner is-tr" /><i class="isc-corner is-bl" /><i class="isc-corner is-br" />
          <img v-if="blueprintIcon" :src="blueprintIcon" alt="" />
        </div>
        <div v-if="!hideRuns" class="isc-ring-label" :style="{ left: `${CX}px`, top: `${CY + 98}px` }">
          <span>{{ runsLabel ?? i18n.t('industry.jobRuns') }}</span>
        </div>
        <div v-if="!hideRuns" class="isc-runs" :style="{ left: `${CX - 46}px`, top: `${CY + 115}px` }">
          <b class="num">{{ runs }}</b>
          <span class="isc-spin">
            <i @click="onRunsStep(1)">▲</i><i @click="onRunsStep(-1)">▼</i>
          </span>
        </div>

        <!-- ME / TE -->
        <div v-if="!hideBonus" class="isc-bonus" :style="{ left: `${CX + 91}px`, top: `${CY - 53}px` }">
          <svg viewBox="0 0 24 20" width="24" height="20"><path d="M3 6 L8 1 H16 L21 6 L12 18 Z" /></svg>
          <b class="num">{{ me }}</b>
          <span class="isc-spin"><i @click="stepValue('me', 1)">▲</i><i @click="stepValue('me', -1)">▼</i></span>
          <u title="ME 0" @click="emit('update:me', 0)">✕</u>
        </div>
        <div v-if="!hideBonus" class="isc-bonus" :style="{ left: `${CX + 91}px`, top: `${CY + 11}px` }">
          <svg viewBox="0 0 24 20" width="24" height="20"><path d="M6 1 H18 L12 10 L18 19 H6 L12 10 Z" /></svg>
          <b class="num">{{ te }}</b>
          <span class="isc-spin"><i @click="stepValue('te', 1)">▲</i><i @click="stepValue('te', -1)">▼</i></span>
          <u title="TE 0" @click="emit('update:te', 0)">✕</u>
        </div>

        <!-- 悬停提示框 -->
        <div
          v-if="tip && tip.groups.length > 0"
          class="isc-tip"
          :class="{ 'is-below': tipStyle['--caret-below'] === '1' }"
          :style="tipStyle"
          @mouseenter="cancelTipHide"
          @mouseleave="hideTipLater"
        >
          <template v-for="group in tip.groups" :key="group.label">
            <div class="isc-tip-head">
              <button v-if="pinned" type="button" class="isc-tip-close" :aria-label="i18n.t('industry.tip.close')" @click="closeTip">✕</button>
              <svg v-if="group.icon === 'datacores'" viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="7" /></svg>
              <svg v-else viewBox="0 0 16 16" width="16" height="16"><path d="M2 3 L7 9 L5 11 L0 5 Z M14 3 L9 9 L11 11 L16 5 Z M6 10 L4 15 H7 L8 11 L9 15 H12 L10 10 Z" /></svg>
              {{ group.label }}
            </div>
            <div v-for="item in group.items" :key="item.typeID" class="isc-tip-row">
              <TypeImage :typeid="item.typeID" class="isc-tip-icon" />
              <TypeLabel class="isc-tip-name" :type-id="item.typeID" :name="item.name" :icon="false" />
              <span class="isc-tip-count num" :class="{ 'is-short': item.have < item.need }">
                {{ item.have.toLocaleString('en-US') }} / {{ item.need.toLocaleString('en-US') }}
              </span>
            </div>
          </template>
          <div class="isc-tip-total">
            <span>{{ i18n.t('industry.tip.price') }}</span>
            <b class="num"><PriceText inline :value="tip.price" /></b>
          </div>
          <div class="isc-tip-total">
            <span>{{ i18n.t('industry.tip.volume') }}</span>
            <b class="num">{{ fmtVolume(tip.volume) }} m³</b>
          </div>
          <div class="isc-tip-actions">
            <button type="button" class="isc-tip-appraise" @click="emit('appraise', tipItems)">
              {{ i18n.t('industry.tip.appraise') }}
            </button>
          </div>
        </div>

        <!-- 右侧面板 -->
        <div
          class="isc-box isc-facility is-action"
          role="button"
          tabindex="0"
          :title="i18n.t('industry.openFacilities')"
          :style="{ left: `${803 + dx}px`, top: '7px', width: '380px', height: '55px' }"
          @click="emit('open-facilities')"
          @keydown.enter="emit('open-facilities')"
        >
          <div>
            <div class="isc-label">{{ i18n.t('industry.facility') }}</div>
            <div class="isc-facility-name">{{ facilityName }}</div>
          </div>
          <TypeRender :typeid="facilityTypeID" :size="128" class="isc-facility-img" />
        </div>
        <div class="isc-loc" :style="{ left: `${803 + dx}px`, top: '66px', width: '380px' }">
          <div class="isc-label">{{ i18n.t('industry.inputLocation') }}</div>
          <button type="button" class="isc-select" :title="i18n.t('industry.openFacilities')" @click="emit('open-facilities')">
            <i class="isc-cube" />{{ inputLabel || i18n.t('industry.itemHangar') }}<em>▾</em>
          </button>
        </div>

        <div
          class="isc-outcome"
          :class="{ 'is-science': isScience, 'is-ship': activity === 'manufacturing' && product.isShip }"
          :style="{ left: `${PANEL_X + dx}px`, top: '123px', width: '408px', height: '252px' }"
        >
          <TypeRender
            v-if="activity === 'manufacturing' && product.isShip && product.typeID"
            :typeid="product.typeID"
            :size="512"
            class="isc-outcome-render"
          />
          <div class="isc-outcome-grid" />
          <div class="isc-outcome-head">{{ i18n.t('industry.outcome') }}</div>
          <div class="isc-outcome-name">
            <RouterLink
              v-if="product.typeID || selectedOutcome?.typeID"
              :to="{
                name: 'types-showinfo',
                params: { typeid: product.typeID || selectedOutcome?.typeID },
              }"
            >
              {{ activity === 'manufacturing' ? product.name || '—' : outcomeTitle }}
            </RouterLink>
            <template v-else>
              {{ activity === 'manufacturing' ? product.name || '—' : outcomeTitle }}
            </template>
          </div>

          <template v-if="activity === 'manufacturing'">
            <div v-if="!product.isShip" class="isc-outcome-box" @mouseenter="showTip('product', PANEL_X + dx + 204, 123 + 86)" @mouseleave="hideTipLater">
              <TypeImage v-if="product.typeID" :typeid="product.typeID" />
            </div>
            <div class="isc-outcome-qty num">x {{ product.quantity.toLocaleString('en-US') }}</div>
          </template>

          <template v-else>
            <div v-if="probabilityText" class="isc-outcome-prob">
              <b class="num">{{ probabilityText }}</b> {{ i18n.t('industry.successPerRun') }}
            </div>
            <div v-if="outcomeExtra?.length" class="isc-outcome-extra">
              <div v-for="line in outcomeExtra" :key="line.label">
                <span>{{ line.label }}</span>
                <b class="num"
                  ><PriceText v-if="line.cost !== undefined" inline :value="line.cost" /><template
                    v-else
                    >{{ line.value }}</template
                  ></b
                >
              </div>
            </div>
            <div class="isc-outcome-band" @click="outcomePicker = !outcomePicker">
              <div class="isc-outcome-box" :class="{ 'is-empty': !selectedOutcome }">
                <img v-if="selectedOutcome" :src="iconUrl(selectedOutcome.typeID, selectedOutcome.isItem ? 'icon' : 'bp')" alt="" />
                <i v-if="selectedOutcome" class="isc-badge" />
              </div>
              <div v-if="selectedOutcome" class="isc-outcome-qty num">x {{ product.quantity }}</div>
            </div>
            <div v-if="outcomeStats !== false" class="isc-outcome-foot">
              <div class="isc-stat">
                <svg viewBox="0 0 24 20" width="22" height="18"><path d="M3 6 L8 1 H16 L21 6 L12 18 Z" /></svg>
                <b class="num"><template v-if="outcomeFromMe !== undefined">{{ outcomeFromMe }} → </template>{{ outcomeMe ?? 0 }}%</b>
                <i :style="{ width: barWidth(outcomeMe ?? 0, 10) }" />
              </div>
              <div class="isc-outcome-runs">
                <span>{{ outcomeRunsLabel ?? i18n.t('industry.invention.runsLabel') }}</span>
                <b class="num">{{ outcomeRuns ?? 1 }}</b>
              </div>
              <div class="isc-stat">
                <svg viewBox="0 0 24 20" width="22" height="18"><path d="M6 1 H18 L12 10 L18 19 H6 L12 10 Z" /></svg>
                <b class="num"><template v-if="outcomeFromTe !== undefined">{{ outcomeFromTe }} → </template>{{ outcomeTe ?? 0 }}%</b>
                <i :style="{ width: barWidth(outcomeTe ?? 0, 20) }" />
              </div>
            </div>
          </template>
        </div>

        <div v-if="outcomePicker && outcomes" class="isc-picker" :style="{ left: `${836 + dx}px` }">
          <div class="isc-picker-title">{{ i18n.t('industry.selectOutcome') }}</div>
          <div
            v-for="(outcome, index) in outcomes"
            :key="outcome.typeID"
            class="isc-picker-row"
            :class="{ 'is-selected': index === outcomeIndex }"
            @click="pickOutcome(index)"
          >
            <img :src="iconUrl(outcome.typeID, outcome.isItem ? 'icon' : 'bp')" alt="" />
            <span>{{ outcome.name }}</span>
            <i>i</i>
          </div>
        </div>

        <div class="isc-loc" :style="{ left: `${803 + dx}px`, top: '384px', width: '380px' }">
          <div class="isc-label">{{ i18n.t('industry.outputLocation') }}</div>
          <button type="button" class="isc-select" :title="i18n.t('industry.openFacilities')" @click="emit('open-facilities')">
            <i class="isc-cube" />{{ outputLabel || i18n.t('industry.itemHangar') }}<em>▾</em>
          </button>
        </div>
        <div class="isc-label isc-total-label" :style="{ left: `${800 + dx}px`, top: '452px' }">{{ i18n.t('industry.jobDuration') }}</div>
        <div class="isc-total num" :style="{ left: `${800 + dx}px`, top: '466px' }">{{ durationText }}</div>
        <div class="isc-label isc-total-label" :style="{ left: `${973 + dx}px`, top: '452px' }">{{ i18n.t('industry.totalJobCost') }}</div>
        <button
          type="button"
          class="isc-payer"
          :title="(payerLabel ? payerLabel + ' · ' : '') + i18n.t('industry.openFacilities')"
          :style="{ left: `${973 + dx}px`, top: '468px' }"
          @click="emit('open-facilities')"
        ><svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="5" r="3.2" /><path d="M2 15 Q2 9 8 9 Q14 9 14 15 Z" /></svg><em>▾</em></button>
        <div class="isc-total num isc-cost" :style="{ left: `${1032 + dx}px`, top: '466px' }"><PriceText inline :value="cost" /></div>

        <div class="isc-bar">
          <IndustryActivityBar
            :activity="activity"
            :available="available"
            :jobs-used="jobsUsed"
            :jobs-max="jobsMax"
            :system-name="systemName"
            :can-start="canStart"
            @select="(value: ActivityKey) => emit('select-activity', value)"
            @facilities="emit('open-facilities')"
            @start="emit('start')"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.isc {
  --accent: #ff9900;
  --accent-ring: #f59300;
  --accent-dim: #3a2300;
  --blue: #3c8fe0;
  background: var(--panel-inset);
  border: 1px solid var(--line);
  font-family: 'Eve Sans Neue', var(--font-ui);
  color: var(--text);
}

.isc.is-science {
  --accent-ring: #2b66ad;
  --accent-dim: #14233a;
}

.isc-wrap {
  position: relative;
  width: 100%;
}

.isc-stage {
  position: absolute;
  left: 0;
  top: 0;
  transform-origin: top left;
  background-color: var(--panel-sub);
  background-image: radial-gradient(circle, var(--line-soft) 1px, transparent 1.4px);
  background-size: 22px 22px;
}

.isc-svg {
  position: absolute;
  left: 0;
  top: 0;
  pointer-events: none;
  overflow: visible;
}

.isc-nodes {
  z-index: 3;
}

.isc-sep rect {
  fill: #0b0a0d;
}

.isc-sep .isc-sep-dot {
  fill: #e6e6e8;
}

.isc-rowicon path {
  fill: #6a696c;
}

/* 任务环 */
.isc-band {
  fill: none;
  stroke: #0b0a0d;
}

.isc-hair {
  fill: none;
  stroke: #2a1c10;
  stroke-width: 1.5;
}

.isc-mid-band {
  fill: none;
  stroke: #131215;
}

.isc-faint {
  fill: none;
  stroke: #2a292d;
  stroke-width: 1.5;
}

.isc-spoke {
  stroke: #1f1e22;
  stroke-width: 1;
}

.isc-bold-outline {
  fill: #0b0a0d;
  stroke: #2a1209;
  stroke-width: 11;
}

.isc-bold-dim {
  fill: none;
  stroke: var(--accent-dim);
  stroke-width: 6;
}

.isc-bold {
  fill: none;
  stroke: var(--accent-ring);
  stroke-width: 6;
}

.isc-tick {
  fill: none;
  stroke: var(--accent-ring);
  stroke-width: 3;
}

.isc-arc path {
  fill: none;
  stroke: #6b2d13;
  stroke-width: 2;
}

.isc-line-base {
  fill: none;
  stroke: #2d1c18;
  stroke-width: 5;
}

.isc-line-dash {
  fill: none;
  stroke: #8a3a14;
  stroke-width: 2;
  stroke-dasharray: 7 6;
}

/* 节点 */
.isc-node {
  pointer-events: auto;
  cursor: help;
}

.isc-node-hit {
  fill: transparent;
}

.isc-node-bg {
  fill: #171619;
}

.isc-node-ring {
  fill: none;
  stroke: #5d2816;
  stroke-width: 6;
  stroke-dasharray: 22 6.4;
}

.isc-node:hover .isc-node-ring {
  stroke: #a2421d;
}

.isc-node-chevron {
  fill: none;
  stroke: #e6e1d8;
  stroke-width: 2.4;
}

.isc-marker-slash {
  stroke: #ff6a1a;
  stroke-width: 3;
}

.isc-slot-corner {
  fill: none;
  stroke: #cfcfd2;
  stroke-width: 1;
}

.isc-slot-paren {
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
}

.isc-slot-icon {
  fill: #5d5c60;
}

.isc.is-science .isc-slot-icon {
  fill: #3a7ac0;
}

.isc-bp-title {
  position: absolute;
  left: 4px;
  top: 4px;
  z-index: 2;
  color: #e3e3e6;
  font-size: var(--t-lg);
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.isc-gear {
  margin-right: 6px;
  color: #b7b6ba;
}

/* 材料格 */
.isc-tile {
  position: absolute;
  width: 56px;
  z-index: 2;
}

.isc-tile-icon {
  position: relative;
  width: 56px;
  height: 56px;
  display: grid;
  place-items: center;
  border: 1px solid #5c2616;
  background: radial-gradient(circle at 50% 58%, #3d2119 0%, #231a1d 62%, #1d191d 100%);
}

.isc-tile-icon::before,
.isc-tile-icon::after {
  content: '';
  position: absolute;
  left: 7px;
  right: 7px;
  height: 2px;
  background: repeating-linear-gradient(90deg, #c4501c 0 5px, transparent 5px 10px);
}

.isc-tile-icon::before {
  top: 2px;
}

.isc-tile-icon::after {
  bottom: 2px;
}

.isc-tile-icon :deep(img) {
  width: 48px;
  height: 48px;
}

.isc-tile-qty {
  margin-top: 3px;
  height: 16px;
  line-height: 14px;
  text-align: center;
  font-size: var(--t-base);
  color: #d3d2d6;
  border: 1px solid #5c2616;
  background-color: #1f1b1f;
  background-image: radial-gradient(circle, #2c262c 1px, transparent 1.2px);
  background-size: 5px 5px;
}

.isc-tile.is-action {
  cursor: pointer;
}

.isc-tile.is-action:hover .isc-tile-icon,
.isc-tile.is-action:focus-visible .isc-tile-icon {
  border-color: var(--accent-ring);
  outline: none;
}

.isc-tile-plus {
  font-style: normal;
  font-size: 28px;
  line-height: 1;
  color: #9a6a52;
}

.isc-tile.is-placeholder .isc-tile-icon {
  background: repeating-linear-gradient(135deg, #2a1812 0 3px, #1b1517 3px 6px);
}

/* 圆环内控件 */
.isc-ring-label {
  position: absolute;
  z-index: 2;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  font-size: var(--t-md);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #a9a8ac;
  white-space: nowrap;
}

.isc-ring-label b {
  font-size: var(--t-lg);
  font-weight: 400;
  color: #e6e6e9;
}

.isc-center-icon {
  position: absolute;
  z-index: 2;
  width: 96px;
  height: 96px;
  transform: translate(-50%, -50%);
  display: grid;
  place-items: center;
}

.isc-center-icon img {
  width: 76px;
  height: 76px;
}

.isc-corner {
  position: absolute;
  width: 12px;
  height: 12px;
  border: 0 solid #d7d6da;
}

.isc-corner.is-tl { left: 2px; top: 2px; border-width: 2px 0 0 2px; }
.isc-corner.is-tr { right: 2px; top: 2px; border-width: 2px 2px 0 0; }
.isc-corner.is-bl { left: 2px; bottom: 2px; border-width: 0 0 2px 2px; }
.isc-corner.is-br { right: 2px; bottom: 2px; border-width: 0 2px 2px 0; }

.isc-runs {
  position: absolute;
  z-index: 2;
  width: 93px;
  height: 38px;
  padding: 0 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #0d0c0f;
  border: 1px solid #1d1b20;
}

.isc-runs b {
  font-size: var(--t-xl);
  font-weight: 400;
  color: #efeff1;
}

.isc-spin {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.isc-spin i {
  font-style: normal;
  font-size: var(--t-xs);
  line-height: 9px;
  color: #a9a8ac;
  cursor: pointer;
}

.isc-spin i:hover {
  color: #fff;
}

.isc-bonus {
  position: absolute;
  z-index: 2;
  width: 98px;
  height: 28px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 4px;
  background: repeating-linear-gradient(135deg, #2c1a1a 0 3px, #1c1416 3px 6px);
  border: 1px solid #38292a;
}

.isc-bonus svg {
  fill: #d7d6da;
}

.isc-bonus b {
  flex: 1;
  font-size: var(--t-xl);
  font-weight: 400;
  color: #efeff1;
}

.isc-bonus u {
  text-decoration: none;
  color: #e4120e;
  font-size: var(--t-md);
  cursor: pointer;
}

/* 提示框 */
.isc-tip {
  position: absolute;
  z-index: 20;
  min-width: 380px;
  max-width: 580px;
  padding: 8px 12px 10px;
  color: var(--text);
  background: var(--panel-sub);
  border: 1px solid var(--line);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.6);
  pointer-events: auto;
}

.isc-tip::after {
  content: '';
  position: absolute;
  left: var(--caret-x);
  bottom: -7px;
  width: 12px;
  height: 12px;
  background: var(--panel-sub);
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  transform: rotate(45deg);
}

.isc-tip.is-below::after {
  bottom: auto;
  top: -7px;
  transform: rotate(225deg);
}

.isc-tip-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  color: #8f8e92;
  font-size: var(--t-md);
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.isc-tip-head svg {
  fill: #8f8e92;
}

.isc-tip-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: var(--t-lg);
}

.isc-tip-icon,
.isc-tip-icon :deep(img) {
  width: 20px;
  height: 20px;
}

.isc-tip-name {
  flex: 1;
  white-space: nowrap;
}

.isc-tip-count {
  color: #8fe05a;
}

.isc-tip-count.is-short {
  color: #ff4310;
}

.isc-tip-total {
  display: flex;
  justify-content: space-between;
  margin-top: 12px;
  font-size: var(--t-lg);
  color: #a9a8ac;
}

.isc-tip-total b {
  font-weight: 400;
  color: #efeff1;
}

.isc-tip-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line-soft);
}

.isc-tip-appraise {
  padding: 4px 14px;
  border: 1px solid var(--accent-ring);
  background: rgba(255, 153, 0, 0.12);
  color: var(--accent-ring);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}

.isc-tip-appraise:hover {
  background: rgba(255, 153, 0, 0.22);
}

/* 右侧面板 */
.isc-box,
.isc-loc,
.isc-outcome,
.isc-total,
.isc-total-label,
.isc-payer,
.isc-picker {
  position: absolute;
  z-index: 2;
}

.isc-box {
  display: flex;
  justify-content: space-between;
  align-items: stretch;
  padding: 4px 0 0 10px;
  background: #0f0d13;
  background-image: linear-gradient(#ff9900, #ff9900), linear-gradient(#ff9900, #ff9900);
  background-size: 6px 1px, 6px 1px;
  background-position: left top, right bottom;
  background-repeat: no-repeat;
}

.isc-label {
  display: flex;
  justify-content: space-between;
  color: #8f8e92;
  font-size: var(--t-md);
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.isc-facility-name {
  margin-top: 2px;
  font-size: var(--t-base);
  color: #d7d6da;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: clip;
  max-width: 290px;
}

.isc-facility-img {
  width: 54px;
  height: 54px;
  object-fit: cover;
}

.isc-loc {
  background: #0f0d13;
}

.isc-loc .isc-label {
  padding: 2px 6px 0 0;
}

.isc-mag {
  width: 12px;
  height: 12px;
  border: 2px solid #c9c8cc;
  border-radius: 50%;
}

.is-action {
  cursor: pointer;
}
.isc-tip-close {
  margin-left: auto;
  order: 9;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}
.isc-select {
  border: 0;
  font: inherit;
  text-align: left;
  width: 100%;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 26px;
  margin-top: 2px;
  padding: 0 8px;
  font-size: var(--t-lg);
  color: #e1e0e4;
  background: #0a090c;
}

.isc-select em {
  margin-left: auto;
  font-style: normal;
  font-size: var(--t-sm);
  color: #bdbcc0;
}

.isc-cube {
  width: 12px;
  height: 12px;
  border: 1px dashed #d7d6da;
  background: #6a696c;
}

.isc-outcome {
  background: linear-gradient(180deg, #0f0d13, #0b0a0e);
  border: 1px solid #5a3a10;
  overflow: hidden;
}

.isc-outcome::before,
.isc-outcome::after {
  content: '';
  position: absolute;
  width: 8px;
  height: 8px;
  border: 0 solid var(--accent);
}

.isc-outcome::before {
  right: 0;
  top: 0;
  border-width: 1px 1px 0 0;
}

.isc-outcome::after {
  left: 0;
  bottom: 0;
  border-width: 0 0 1px 1px;
}

.isc.is-science .isc-outcome {
  border-color: #1d3550;
}

.isc-outcome-grid {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, transparent 49.7%, #1d1c20 49.7% 50.3%, transparent 50.3%) 0 0 / 100% 100%,
    linear-gradient(0deg, transparent 49.7%, #1d1c20 49.7% 50.3%, transparent 50.3%) 0 0 / 100% 100%;
  opacity: 0.8;
}

.isc-outcome-render {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.9;
}

.isc-outcome.is-ship .isc-outcome-grid {
  display: none;
}

.isc-outcome-head {
  position: absolute;
  left: 16px;
  top: 10px;
  z-index: 1;
  color: var(--accent);
  font-size: var(--t-lg);
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.isc.is-science .isc-outcome-head {
  color: var(--blue);
}

.isc-outcome-name {
  position: absolute;
  left: 16px;
  top: 32px;
  z-index: 1;
  font-size: var(--t-xl);
  color: #efeff1;
}

.isc-outcome-name a {
  color: inherit;
  text-decoration: none;
}

.isc-outcome-name a:hover {
  color: var(--accent-ring);
  text-decoration: underline;
}

.isc-outcome-prob {
  position: absolute;
  left: 16px;
  top: 60px;
  z-index: 1;
  font-size: var(--t-base);
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: #dcdcdf;
}

.isc-outcome-prob b {
  font-weight: 400;
  color: var(--blue);
}

.isc-outcome-extra {
  position: absolute;
  left: 16px;
  right: 16px;
  top: 196px;
  z-index: 1;
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: var(--t-xs);
  line-height: 14px;
  white-space: nowrap;
  color: #a9a8ac;
}

.isc-outcome-extra span {
  margin-right: 6px;
}

.isc-outcome-extra b {
  font-weight: 400;
  color: #e6e6e9;
}

.isc-outcome-box {
  position: absolute;
  left: 50%;
  top: 86px;
  z-index: 1;
  width: 80px;
  height: 80px;
  transform: translateX(-50%);
  display: grid;
  place-items: center;
  background: #1c1b1f;
}

.isc-outcome-box :deep(img),
.isc-outcome-box img {
  width: 72px;
  height: 72px;
}

.isc-outcome-box.is-empty {
  border: 1px solid #b0482a;
  background: repeating-linear-gradient(45deg, #7b3818 0 3px, #1a1314 3px 7px);
}

.isc-badge {
  position: absolute;
  left: 0;
  top: 0;
  width: 0;
  height: 0;
  border-top: 22px solid #b9741c;
  border-right: 22px solid transparent;
}

.isc-outcome-qty {
  position: absolute;
  left: 0;
  right: 0;
  top: 170px;
  z-index: 1;
  text-align: center;
  font-size: var(--t-xl);
  color: #e6e6e9;
}

.isc-outcome-band {
  position: absolute;
  left: 0;
  right: 0;
  top: 84px;
  height: 82px;
  cursor: pointer;
  background: linear-gradient(
    90deg,
    #142a3e 0,
    #11212e 6%,
    #0c1010 22%,
    #0c1010 78%,
    #11212e 94%,
    #152534 100%
  );
}

.isc-outcome-band .isc-outcome-box {
  top: 2px;
}

.isc-outcome-band .isc-outcome-qty {
  top: 84px;
  font-size: var(--t-xl);
}

.isc-outcome-foot {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 8px;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
}

.isc-stat {
  position: relative;
  min-width: 90px;
  white-space: nowrap;
  height: 30px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px;
  background: #0d1318;
  border: 1px solid #1b3550;
  overflow: hidden;
}

.isc-stat svg {
  fill: #d7d6da;
}

.isc-stat b {
  font-size: var(--t-lg);
  font-weight: 400;
  color: var(--blue);
}

.isc-stat i {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 4px;
  background: var(--blue);
}

.isc-outcome-runs {
  display: flex;
  flex-direction: column;
  align-items: center;
  font-size: var(--t-md);
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: #a9a8ac;
}

.isc-outcome-runs {
  line-height: 15px;
}

.isc-outcome-runs b {
  font-size: var(--t-lg);
  font-weight: 400;
  color: #efeff1;
}

.isc-picker {
  left: 836px;
  top: 0;
  width: 330px;
  z-index: 30;
  background: #010101;
  border: 1px solid #302927;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
  max-height: 330px;
  overflow-y: auto;
}

.isc-picker-title {
  padding: 8px 10px;
  color: #a9a8ac;
  font-size: var(--t-lg);
}

.isc-picker-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 3px 10px;
  font-size: var(--t-lg);
  cursor: pointer;
}

.isc-picker-row:hover,
.isc-picker-row.is-selected {
  background: #1c1b1f;
}

.isc-picker-row img {
  width: 30px;
  height: 30px;
}

.isc-picker-row span {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
}

.isc-picker-row i {
  width: 14px;
  height: 14px;
  line-height: 14px;
  text-align: center;
  font-size: var(--t-sm);
  font-style: normal;
  color: #010101;
  background: #d7d6da;
  border-radius: 50%;
}

.isc-total-label {
  white-space: nowrap;
}

.isc-total {
  font-size: var(--t-xl);
  color: #efeff1;
  white-space: nowrap;
}

.isc-payer {
  border: 0;
  font: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 60px;
  height: 26px;
  padding: 0 8px;
  background: #0b0a0d;
  clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 100%, 0 100%);
}

.isc-payer svg {
  fill: #efeff1;
}

.isc-payer em {
  font-style: normal;
  font-size: var(--t-sm);
  color: #bdbcc0;
}

.isc-bar {
  position: absolute;
  left: 0;
  top: v-bind("stageH + 'px'");
}

@media (max-width: 720px) {
  .isc-tip {
    display: none;
  }
}
</style>
