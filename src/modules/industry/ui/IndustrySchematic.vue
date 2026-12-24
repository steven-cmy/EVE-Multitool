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
 * - 连线状态（画法依据 CCP 2014 年的工业界面设计稿）：满足是蓝色实线 + 箭头，缺少是橙色虚线 + 斜杠，
 *   没有数据是灰色点线 + 问号，没登录（模拟）全部是蓝色虚线；哪一段看什么条件见 schematic/readyGroups.ts。
 * 所有位置都由下面的常量和行布局算法计算，不是逐元素硬编码。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import TypeImage from '@/shared/type/TypeImage.vue';
import { clamp, iconUrl } from './schematic/helpers';
import { useTypeNames } from '@/shared/type/useTypeNames';
import type { JobReadiness, ReadyKind } from '@/modules/industry/store/useJobReadiness';
import { KINDS_OF, blueprintGroup, jobGroup, materialGroup, notesFor, schematicStates, skillGroup, tileState } from './schematic/readyGroups';
import SchematicTip from './schematic/SchematicTip.vue';
import type { TipContent, TipGroup } from './schematic/SchematicTipBody.vue';
import SchematicEmpty from './schematic/SchematicEmpty.vue';
import SchematicNode from './schematic/SchematicNode.vue';
import type { ReadyState } from '@/modules/industry/domain/readiness';
import SchematicFacility from './schematic/SchematicFacility.vue';
import SchematicOutcomePanel from './schematic/SchematicOutcome.vue';
import SchematicTotals from './schematic/SchematicTotals.vue';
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
    /** 用的是拷贝：中间的蓝图用拷贝的图标 */
    blueprintCopy?: boolean;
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
    /** 开工条件：技能、材料、蓝图、槽位；决定连线状态和悬停说明 */
    readiness?: JobReadiness;
  }>(),
  { outcomeStats: true },
);

const emit = defineEmits<{
  /** typed：直接输入的数字（微调按钮为 undefined） */
  'update:runs': [value: number, typed?: boolean];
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
const { nameOf } = useTypeNames();
const states = computed(() => schematicStates(props.rows, props.readiness));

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
const JOB_X = CX + 71; // 槽位节点：图标和 ME / TE 框之间
const JOB_R = 11;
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
  const lines: { d: string; state: ReadyState }[] = [];
  const contacts: { x: number; y: number }[] = [];
  const cy = CY.value;

  for (const placed of layout.value.placed) {
    const state = states.value.rows[placed.row.key] ?? 'idle';
    const push = (d: string) => lines.push({ d, state });
    const count = placed.row.tiles.length;
    const rowLines = placed.lines;
    const rowRight = (index: number) =>
      TILES_X + Math.min(PER_LINE, count - PER_LINE * index) * STEP - (STEP - TILE);
    const lineY = (index: number) => placed.contentTop + index * LINE_PITCH + LINE_H / 2;

    if (rowLines === 1) {
      push(`M${rowRight(0) + 2} ${placed.nodeY} H${placed.nodeX - NODE_R}`);
    } else {
      const elbow = rowRight(0) + 8;
      for (let index = 0; index < rowLines; index += 1) {
        push(`M${rowRight(index) + 2} ${lineY(index)} H${elbow}`);
      }
      push(`M${elbow} ${lineY(0)} V${lineY(rowLines - 1)}`);
      push(`M${elbow} ${placed.nodeY} H${placed.nodeX - NODE_R}`);
    }

    const contact = contactPoint(placed.nodeX, placed.nodeY);
    contacts.push(contact);
    const start = contact.diagonal
      ? {
          x: placed.nodeX + (contact.x - placed.nodeX > 0 ? NODE_R * Math.SQRT1_2 : 0),
          y: placed.nodeY + (contact.y - placed.nodeY) / Math.abs(contact.y - placed.nodeY || 1) * NODE_R * Math.SQRT1_2,
        }
      : { x: placed.nodeX + NODE_R, y: placed.nodeY };
    push(`M${start.x} ${start.y} L${contact.x} ${contact.y}`);
  }

  // 内圈 → 汇总圆圈（材料），汇总圆圈 → 图标（技能），图标 → 右侧面板（槽位和设施）
  const { materials, skills, job } = states.value;
  if (layout.value.placed.length > 0) {
    lines.push({ d: `M${CX - R_IN} ${cy} H${CX - MARKER_R - NODE_R}`, state: materials });
  }
  lines.push({ d: `M${CX - MARKER_R + NODE_R} ${cy} H${CX - 50}`, state: skills });
  lines.push({ d: `M${CX + 50} ${cy} H${JOB_X - JOB_R}`, state: job });
  lines.push({ d: `M${JOB_X + JOB_R} ${cy} H${PANEL_X + dx.value}`, state: job });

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

/** 每组材料的圆圈按物品分段；汇总圆圈按“技能 + 各组材料”分段 */
const segmentsOf = (row: SchematicRow) => row.tiles.map((tile) => tileState(tile, props.readiness));
const allSegments = computed(() => [
  ...(props.readiness?.active ? [states.value.skills] : []),
  ...layout.value.placed.map((placed) => states.value.rows[placed.row.key] ?? 'idle'),
]);
const stateText = (state: ReadyState) => (state === 'idle' ? '' : i18n.t(`industry.ready.state.${state}`));
const nodeLabel = (label: string, state: ReadyState) => [label, stateText(state)].filter(Boolean).join('：');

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

const blueprintIcon = computed(() => iconUrl(props.blueprintTypeID, props.blueprintCopy ? 'bpc' : 'bp'));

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

/** 和游戏一样可以直接输入流程数；超出上限按上限，不是数字就还原 */
const onRunsInput = (event: Event) => {
  const input = event.target as HTMLInputElement;
  const value = Math.round(Number(input.value));
  if (input.value.trim() !== '' && Number.isFinite(value)) {
    emit('update:runs', clamp(value, 1, Math.max(1, props.maxRuns)), true);
  }
  void nextTick(() => (input.value = String(props.runs)));
};

// ---- 悬停统计提示框 ----
const hovered = ref<{ key: string; x: number; y: number }>();

const tipFor = (key: string): TipContent => {
  const groups: TipGroup[] = [];
  const ready = props.readiness?.active ? props.readiness : undefined;
  let price = 0;
  let volume = 0;
  // 有一种没有价格，总价就不给，不把它当成 0
  const addTile = (tile: SchematicTile) => {
    price += (tile.unitPrice ?? Number.NaN) * tile.quantity;
    volume += (tile.volume ?? 0) * tile.quantity;
  };

  if (key === 'job') {
    if (ready) groups.push(jobGroup(ready, i18n.t));
    return { groups, price, volume, totals: false, notes: notesFor(KINDS_OF.job, props.readiness, i18n.t) };
  }

  if (key === 'product') {
    const product = props.product;
    const blueprint = ready && blueprintGroup(ready, i18n.t);
    if (blueprint) groups.push(blueprint);
    groups.push({
      label: i18n.t('industry.outcome'),
      icon: 'outcome',
      items: [{ typeID: product.typeID ?? 0, name: product.name, need: product.quantity, blueprint: ['copying', 'invention', 'reverse'].includes(props.activity) ? 'bpc' : undefined }],
    });
    price = (product.unitPrice ?? Number.NaN) * product.quantity;
    volume = (product.volume ?? 0) * product.quantity;
    return { groups, price, volume, totals: true, notes: blueprint ? notesFor(KINDS_OF.product, props.readiness, i18n.t) : [] };
  }

  if (key === 'all' && ready) groups.push(skillGroup(ready, nameOf, i18n.t));
  for (const placed of layout.value.placed) {
    if (key !== 'all' && placed.row.key !== key) {
      continue;
    }
    const group = materialGroup(placed.row, props.readiness);
    if (!group) {
      continue;
    }
    groups.push(group);
    placed.row.tiles.filter((tile) => !tile.placeholder).forEach(addTile);
  }
  const onlyBlueprint = key !== 'all' && layout.value.placed.find((placed) => placed.row.key === key)?.row.icon === 'blueprint';
  return {
    groups,
    price,
    volume,
    totals: price > 0 || volume > 0 || Number.isNaN(price),
    notes: notesFor(onlyBlueprint ? KINDS_OF.product : key === 'all' ? KINDS_OF.all : KINDS_OF.material, props.readiness, i18n.t),
  };
};

const tip = computed(() => (hovered.value ? tipFor(hovered.value.key) : undefined));

const tipStyle = computed(() => {
  if (!hovered.value || !tip.value) {
    return {};
  }
  const rows = tip.value.groups.reduce((sum, group) => sum + group.items.length + (group.lines?.length ?? 0) + 1, 0);
  const height = rows * 28 + tip.value.notes.length * 30 + (tip.value.totals ? 84 : 20);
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
    if (group.icon === 'skills') continue;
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

// ---- 产物 ----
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
  emit('select-outcome', index);
};

</script>

<template>
  <div class="isc" :class="{ 'is-science': isScience }">
    <div ref="wrap" class="isc-wrap" :style="{ height: `${(stageH + 48) * scale}px` }">
      <div class="isc-stage" :style="{ width: `${stageW}px`, height: `${stageH + 48}px`, '--iab-w': `${stageW}px`, transform: `scale(${scale})` }">
        <div v-if="blueprintTypeID" class="isc-bp-title"><span class="isc-gear">⚙</span>{{ title }}</div>

        <SchematicEmpty v-if="!blueprintTypeID" :width="stageW" :height="stageH" :cx="CX" :cy="CY" @open="emit('open-blueprints')" />
        <template v-else>
        <span v-if="readiness?.simulated" class="isc-sim">{{ i18n.t('industry.ready.simTitle') }}</span>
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

          <g class="isc-lines">
            <g v-if="geometry.arc" :class="`is-${states.materials}`"><path class="isc-line-base" :d="geometry.arc" /><path class="isc-line" :d="geometry.arc" /></g>
            <g v-for="(line, index) in geometry.lines" :key="index" :class="`is-${line.state}`">
              <path class="isc-line-base" :d="line.d" />
              <path class="isc-line" :d="line.d" />
            </g>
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
            :class="[`is-${tileState(tile, readiness)}`, { 'is-placeholder': tile.placeholder, 'is-action': tile.action }]"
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
            <i class="isc-tile-bar" />
            <div class="isc-tile-qty">{{ tile.placeholder ? '' : formatCompactQuantity(tile.quantity) }}</div>
          </div>
        </template>

        <!-- 节点（悬停显示该节点下全部材料的统计） -->
        <svg class="isc-svg isc-nodes" :viewBox="`0 0 ${stageW} ${stageH}`" :width="stageW" :height="stageH">
          <SchematicNode
            v-for="placed in layout.placed"
            :key="placed.row.key"
            :x="placed.nodeX"
            :y="placed.nodeY"
            :r="NODE_R"
            :state="states.rows[placed.row.key] ?? 'idle'"
            :segments="segmentsOf(placed.row)"
            :label="nodeLabel(placed.row.label, states.rows[placed.row.key] ?? 'idle')"
            @show="showTip(placed.row.key, placed.nodeX, placed.nodeY)"
            @hide="hideTipLater"
            @pin="pinTip(placed.row.key, placed.nodeX, placed.nodeY)"
          />
          <SchematicNode
            :x="CX - MARKER_R"
            :y="CY"
            :r="NODE_R"
            :state="states.all"
            :segments="allSegments"
            :label="nodeLabel(`${i18n.t('industry.ready.skills')} + ${i18n.t('industry.materials')}`, states.all)"
            @show="showTip('all', CX - MARKER_R, CY)"
            @hide="hideTipLater"
            @pin="pinTip('all', CX - MARKER_R, CY)"
          />
          <SchematicNode
            :x="JOB_X"
            :y="CY"
            :r="JOB_R"
            :state="states.job"
            :segments="[states.job]"
            :label="nodeLabel(i18n.t('industry.ready.job'), states.job)"
            @show="showTip('job', JOB_X, CY)"
            @hide="hideTipLater"
            @pin="pinTip('job', JOB_X, CY)"
          />
        </svg>

        <!-- 圆环内文字 / 控件 -->
        <div v-if="!hideRuns" class="isc-ring-label" :style="{ left: `${CX}px`, top: `${CY - 133}px` }">
          <span>{{ maxRunsLabel }}</span>
          <b class="num">{{ maxRuns }}</b>
        </div>
        <div
          class="isc-center-icon"
          :class="`is-${states.blueprint}`"
          role="button"
          tabindex="0"
          :aria-label="nodeLabel(i18n.t('industry.ready.blueprint'), states.blueprint)"
          :style="{ left: `${CX}px`, top: `${CY}px` }"
          @mouseenter="showTip('product', CX, CY - 40)"
          @mouseleave="hideTipLater"
          @click="pinTip('product', CX, CY - 40)"
          @keydown.enter="pinTip('product', CX, CY - 40)"
        >
          <b v-if="states.blueprint === 'missing' || states.blueprint === 'unknown'" class="isc-center-mark">{{ states.blueprint === 'missing' ? '✕' : '?' }}</b>
          <i class="isc-corner is-tl" /><i class="isc-corner is-tr" /><i class="isc-corner is-bl" /><i class="isc-corner is-br" />
          <img v-if="blueprintIcon" :src="blueprintIcon" alt="" />
        </div>
        <div v-if="!hideRuns" class="isc-ring-label" :style="{ left: `${CX}px`, top: `${CY + 98}px` }">
          <span>{{ runsLabel ?? i18n.t('industry.jobRuns') }}</span>
        </div>
        <div v-if="!hideRuns" class="isc-runs" :style="{ left: `${CX - 46}px`, top: `${CY + 115}px` }">
          <input class="num" inputmode="numeric" :value="runs" :aria-label="runsLabel ?? i18n.t('industry.jobRuns')" @change="onRunsInput" @focus="($event.target as HTMLInputElement).select()" />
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
        <SchematicTip
          v-if="tip && tip.groups.length > 0"
          :tip="tip"
          :tip-style="tipStyle"
          :pinned="pinned"
          @enter="cancelTipHide"
          @leave="hideTipLater"
          @close="closeTip"
          @appraise="emit('appraise', tipItems)"
          @refresh="(kind: ReadyKind) => readiness?.refresh(kind)"
        />

        <!-- 右侧面板 -->
        <SchematicFacility
          :dx="dx"
          :facility-name="facilityName"
          :facility-type-i-d="facilityTypeID"
          :input-label="inputLabel"
          @open-facilities="emit('open-facilities')"
        />

        <SchematicOutcomePanel
          :dx="dx"
          :panel-x="PANEL_X"
          :activity="activity"
          :is-science="isScience"
          :product="product"
          :outcomes="outcomes"
          :outcome-index="outcomeIndex"
          :selected-outcome="selectedOutcome"
          :outcome-title="outcomeTitle"
          :probability-text="probabilityText"
          :outcome-extra="outcomeExtra"
          :outcome-stats="outcomeStats"
          :outcome-from-me="outcomeFromMe"
          :outcome-from-te="outcomeFromTe"
          :outcome-me="outcomeMe"
          :outcome-te="outcomeTe"
          :outcome-runs="outcomeRuns"
          :outcome-runs-label="outcomeRunsLabel"
          @show-tip="showTip"
          @hide-tip="hideTipLater"
          @pick="pickOutcome"
        />

        <SchematicTotals
          :dx="dx"
          :output-label="outputLabel"
          :duration-text="durationText"
          :payer-label="payerLabel"
          :cost="cost"
          @open-facilities="emit('open-facilities')"
        />

        </template>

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
  --ready-ok: #3f78c4;
  --ready-missing: #e2571c;
  --ready-unknown: #77767c;
  background: var(--panel-inset);
  border: 1px solid var(--line);
  font-family: 'Eve Sans Neue', var(--font-ui);
  color: var(--text);
}

/* 说明可能伸到示意图外，打开时要盖住下面的表单 */
.isc:has(.isc-tip) {
  position: relative;
  z-index: 5;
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

/* 连线：满足蓝色实线，缺少橙色虚线，没有数据灰色点线 */
.isc-lines path {
  fill: none;
}

.isc-line-base {
  stroke: #17273d;
  stroke-width: 5;
}

.isc-line {
  stroke: var(--ready-ok);
  stroke-width: 2;
}

.isc-lines .is-missing .isc-line-base {
  stroke: #2d1c18;
}

.isc-lines .is-missing .isc-line {
  stroke: var(--ready-missing);
  stroke-dasharray: 8 5;
}

.isc-lines .is-unknown .isc-line-base,
.isc-lines .is-idle .isc-line-base {
  stroke: transparent;
}

.isc-lines .is-unknown .isc-line,
.isc-lines .is-idle .isc-line {
  stroke: var(--ready-unknown);
  stroke-dasharray: 2 5;
}

.isc-lines .is-sim .isc-line {
  stroke-dasharray: 8 5;
}

.isc-sim {
  position: absolute;
  left: 390px;
  top: 6px;
  z-index: 2;
  padding: 1px 10px;
  border: 1px dashed var(--ready-ok);
  color: #8fbcf2;
  font-size: var(--t-md);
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
  border: 1px solid #3a393f;
  border-bottom: 0;
  background: #15161b;
}

.isc-tile-bar {
  display: block;
  height: 3px;
  background: var(--ready-ok);
}

.isc-tile.is-sim .isc-tile-bar {
  background: repeating-linear-gradient(90deg, var(--ready-ok) 0 6px, #17273d 6px 9px);
}

.isc-tile.is-missing .isc-tile-bar {
  background: repeating-linear-gradient(90deg, var(--ready-missing) 0 6px, #2d1c18 6px 9px);
}

.isc-tile.is-unknown .isc-tile-bar,
.isc-tile.is-idle .isc-tile-bar {
  background: repeating-linear-gradient(90deg, #55545a 0 2px, transparent 2px 5px);
}

.isc-tile.is-missing .isc-tile-icon,
.isc-tile.is-missing .isc-tile-qty {
  border-color: #7a3317;
}

.isc-tile-icon :deep(img) {
  width: 48px;
  height: 48px;
}

.isc-tile-qty {
  height: 16px;
  line-height: 14px;
  text-align: center;
  font-size: var(--t-base);
  color: #d3d2d6;
  border: 1px solid #3a393f;
  border-top: 0;
  background-color: #1b1c21;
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
  font-size: 2rem;
  line-height: 1;
  color: #8f8e92;
}

.isc-tile.is-placeholder .isc-tile-icon {
  background: repeating-linear-gradient(135deg, #22242a 0 3px, #15161b 3px 6px);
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

.isc-center-icon.is-missing .isc-corner {
  border-color: var(--ready-missing);
}

.isc-center-icon.is-unknown .isc-corner {
  border-color: var(--ready-unknown);
}

.isc-center-mark {
  position: absolute;
  right: -4px;
  bottom: -4px;
  z-index: 1;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #171619;
  border: 2px solid var(--ready-unknown);
  color: #e6e6e9;
  font-size: var(--t-sm);
  line-height: 1;
}

.isc-center-icon.is-missing .isc-center-mark {
  border-color: var(--ready-missing);
  color: var(--ready-missing);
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

.isc-runs:focus-within {
  border-color: var(--accent-ring);
}

.isc-runs input {
  width: 60px;
  padding: 0;
  border: 0;
  outline: none;
  background: none;
  font: inherit;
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
  background: #15161b;
  border: 1px solid #3a393f;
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
  color: #a9a8ac;
  font-size: var(--t-md);
  cursor: pointer;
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

.isc-bar {
  position: absolute;
  left: 0;
  top: v-bind("stageH + 'px'");
}
</style>