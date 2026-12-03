<script setup lang="ts">
/**
 * 任务环下方的活动栏（游戏 industry 窗口底部）。
 * 按钮顺序固定：制造 / 材料研究 / 时间研究 / 复制 / 发明 / 反应。
 * 状态规律（来自截图）：
 *  - 当前选中：制造为琥珀色 #7f4c00，科学类为蓝色 #245080，白色图标
 *  - 该蓝图可用：深蓝底 + 斜纹，白色图标
 *  - 不可用：深灰底，灰色图标
 */
import { useI18n } from 'vue-i18n';

export type ActivityKey = 'manufacturing' | 'me' | 'te' | 'copying' | 'invention' | 'reverse' | 'reaction';
/** 当前活动：制造用琥珀色，其余都用科学蓝 */
export type IndustryActivity = ActivityKey;

const props = defineProps<{
  activity: IndustryActivity;
  /** 这张蓝图是否有对应活动 */
  available: Record<ActivityKey, boolean>;
  /** 当前这次计算要开的任务数（拆分后） */
  jobsUsed?: number;
  /** 角色技能算出的槽位上限；没有时不显示上限 */
  jobsMax?: number;
  /** 控制范围里显示的星系名 */
  systemName?: string;
  /** 开始按钮：把当前计算加入生产计划 */
  canStart?: boolean;
}>();
const emit = defineEmits<{ select: [activity: ActivityKey]; facilities: []; start: [] }>();
const i18n = useI18n();

const KEYS: ActivityKey[] = ['manufacturing', 'me', 'te', 'copying', 'invention', 'reverse', 'reaction'];
const stateOf = (key: ActivityKey): 'active' | 'available' | 'disabled' => {
  if (key === props.activity) {
    return 'active';
  }
  return props.available[key] ? 'available' : 'disabled';
};

const onClick = (key: ActivityKey) => {
  if (props.available[key]) {
    emit('select', key);
  }
};

const isScience = () => props.activity !== 'manufacturing';
const jobsLabel = () =>
  props.activity === 'manufacturing' ? 'industry.manufacturingJobs' : props.activity === 'reaction' ? 'industry.reactionJobs' : 'industry.scienceJobs';
</script>

<template>
  <div class="iab" :class="{ 'is-science': isScience() }">
    <div class="iab-info">
      <div>
        <span>{{ i18n.t(jobsLabel()) }}</span>
        <b class="num">{{ jobsUsed ?? 0 }} /</b>
        <b class="num iab-accent">{{ jobsMax ?? '—' }}</b>
      </div>
      <div>
        <span>{{ i18n.t('industry.controlRange') }}</span>
        <button type="button" class="iab-link iab-accent" :title="i18n.t('industry.openFacilities')" @click="emit('facilities')">
          {{ systemName || i18n.t('industry.currentSystem') }}
        </button>
      </div>
    </div>

    <div class="iab-buttons">
      <button
        v-for="key in KEYS"
        :key="key"
        type="button"
        class="iab-btn"
        :class="`is-${stateOf(key)}`"
        :disabled="stateOf(key) === 'disabled'"
        :title="i18n.t(`industry.activities.${key}`) + (available[key] ? '' : ` (${i18n.t('industry.activityNone')})`)"
        @click="onClick(key)"
      >
        <svg viewBox="0 0 32 28" width="32" height="28" aria-hidden="true">
          <!-- 制造：工厂 -->
          <g v-if="key === 'manufacturing'">
            <path d="M3 24 V11 L10 15 V11 L17 15 V4 H22 V24 Z M24 24 V12 H29 V24 Z" />
          </g>
          <!-- 材料研究：工厂 + 钻石 -->
          <g v-else-if="key === 'me'">
            <path d="M2 22 V9 L8 12 V9 L14 12 V3 H18 V22 Z" />
            <path d="M16 17 L20 13 H27 L31 17 L23.5 26 Z" />
          </g>
          <!-- 时间研究：工厂 + 沙漏 -->
          <g v-else-if="key === 'te'">
            <path d="M2 22 V9 L8 12 V9 L14 12 V3 H18 V22 Z" />
            <path d="M21 14 H30 L25.5 20 L30 26 H21 L25.5 20 Z" />
          </g>
          <!-- 复制：双烧瓶 -->
          <g v-else-if="key === 'copying'">
            <path d="M8 3 H14 V4 H13 V10 L18 20 H4 L9 10 V4 H8 Z" />
            <path d="M18 8 H24 V9 H23 V14 L29 25 H13 L19 14 V9 H18 Z" />
          </g>
          <!-- 发明：显微镜 -->
          <g v-else-if="key === 'invention'">
            <path d="M14 3 L19 5 L16 13 L12 11 Z M10 14 L20 17 L19 20 Q24 20 24 14 L27 15 Q26 24 17 24 L17 25 H26 V27 H6 V25 H14 V23 L9 17 Z" />
          </g>
          <!-- 逆向：倒带 -->
          <g v-else-if="key === 'reverse'">
            <path d="M16 4 L3 14 L16 24 Z M29 4 L16 14 L29 24 Z" />
          </g>
          <!-- 反应：分子 -->
          <g v-else class="iab-molecule">
            <circle cx="9" cy="20" r="3" />
            <circle cx="17" cy="14" r="3" />
            <circle cx="25" cy="6" r="3" />
            <circle cx="25" cy="22" r="3" />
            <path d="M11 18 L15 16 M19 12 L23 8 M19 16 L23 20" />
          </g>
        </svg>
      </button>
    </div>

    <button type="button" class="iab-start" :disabled="!canStart" :title="i18n.t('industry.startHint')" @click="emit('start')">
      {{ i18n.t('industry.start') }}
    </button>
  </div>
</template>

<style scoped>
.iab {
  position: relative;
  width: var(--iab-w, 1200px);
  height: 48px;
  background: #111013;
  border-top: 1px solid #1d1b20;
}

.iab-info {
  position: absolute;
  left: 12px;
  top: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--t-base);
  line-height: 20px;
  color: #a5a4a8;
}

.iab-info span {
  display: inline-block;
  min-width: 118px;
  margin-right: 6px;
}

.iab-info b {
  font-weight: 500;
  color: #e3e3e6;
}

.iab-info .iab-accent {
  color: #ff9900;
}

.iab.is-science .iab-accent {
  color: #3c8fe0;
}

.iab-buttons {
  position: absolute;
  left: 442px;
  top: 2px;
  display: flex;
  gap: 4px;
}

.iab-btn {
  width: 49px;
  height: 42px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  cursor: pointer;
  /* 切掉左下和右上两个角 */
  clip-path: polygon(0 0, calc(100% - 7px) 0, 100% 7px, 100% 100%, 7px 100%, 0 calc(100% - 7px));
}

.iab-btn svg {
  fill: #ffffff;
  stroke: none;
}

.iab-btn.is-disabled {
  cursor: default;
  background: #1f1e20;
}

.iab-btn.is-disabled svg {
  fill: #4b4a4d;
}

.iab-btn.is-available {
  background:
    repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.05) 0 3px, transparent 3px 6px),
    #1e2b3b;
}

.iab-btn.is-active {
  background: #7f4c00;
}

.iab.is-science .iab-btn.is-active {
  background: #245080;
}

.iab-molecule circle {
  fill: none;
  stroke: currentColor;
}

.iab-btn.is-disabled .iab-molecule circle,
.iab-btn.is-disabled .iab-molecule path {
  stroke: #4b4a4d;
}

.iab-btn:not(.is-disabled) .iab-molecule circle,
.iab-btn:not(.is-disabled) .iab-molecule path {
  stroke: #fff;
}

.iab-molecule path {
  fill: none;
  stroke-width: 1.5;
}

.iab-start:not(:disabled) {
  color: #fff;
  background: #7f4c00;
  border-color: #a8670a;
  cursor: pointer;
}

.iab-link {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-weight: 500;
  text-decoration: underline dotted;
  cursor: pointer;
}

.iab-start {
  position: absolute;
  left: 1103px;
  top: 6px;
  width: 81px;
  height: 38px;
  color: #6f6e72;
  font-size: var(--t-lg);
  font-family: inherit;
  background: #1a191c;
  border: 1px solid #28272a;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%);
}
</style>
