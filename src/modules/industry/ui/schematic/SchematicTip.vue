<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { ReadyState } from '@/modules/industry/domain/readiness';
import type { ReadyAccess, ReadyKind } from '@/modules/industry/store/useJobReadiness';
import type { RowIcon } from '../IndustrySchematic.vue';

export interface TipItem {
  typeID: number;
  name: string;
  need: number;
  /** 没有数据时为 undefined：只写需要多少，不写成 0 */
  have?: number;
  state?: ReadyState;
}
export interface TipLine {
  text: string;
  state?: ReadyState;
}
export interface TipGroup {
  label: string;
  icon: RowIcon | 'outcome' | 'skills' | 'job';
  items: TipItem[];
  /** 没有物品的条目（蓝图、槽位）用文字写 */
  lines?: TipLine[];
}
/** 某种角色数据的情况：缺数据时给出登录 / 授权 / 读取的操作 */
export interface TipNote {
  kind: ReadyKind;
  access: ReadyAccess;
  /** 补充说明（例如库存只算了哪些位置） */
  extra?: string;
}

defineProps<{
  tip: { groups: TipGroup[]; price: number; volume: number; totals: boolean; notes: TipNote[] };
  tipStyle: Record<string, string>;
  pinned: boolean;
}>();
const emit = defineEmits<{
  enter: [];
  leave: [];
  close: [];
  appraise: [];
  refresh: [kind: ReadyKind];
}>();
const i18n = useI18n();

const MARKS: Partial<Record<ReadyState, string>> = { ok: '✓', missing: '✕', unknown: '?' };
const markOf = (state: ReadyState | undefined) => (state ? MARKS[state] : undefined);
const stateLabel = (state: ReadyState | undefined) =>
  state && state !== 'idle' ? i18n.t(`industry.ready.state.${state}`) : undefined;
const timeText = (value: number) => new Date(value).toLocaleString(i18n.locale.value);

const fmtVolume = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });
</script>

<template>
  <div
    class="isc-tip"
    :class="{ 'is-below': tipStyle['--caret-below'] === '1' }"
    :style="tipStyle"
    @mouseenter="emit('enter')"
    @mouseleave="emit('leave')"
  >
    <template v-for="group in tip.groups" :key="group.label">
      <div class="isc-tip-head">
        <button v-if="pinned" type="button" class="isc-tip-close" :aria-label="i18n.t('industry.tip.close')" @click="emit('close')">✕</button>
        <svg v-if="group.icon === 'datacores'" viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="7" /></svg>
        <svg v-else viewBox="0 0 16 16" width="16" height="16"><path d="M2 3 L7 9 L5 11 L0 5 Z M14 3 L9 9 L11 11 L16 5 Z M6 10 L4 15 H7 L8 11 L9 15 H12 L10 10 Z" /></svg>
        {{ group.label }}
      </div>
      <div v-for="item in group.items" :key="item.typeID" class="isc-tip-row">
        <TypeImage :typeid="item.typeID" class="isc-tip-icon" />
        <TypeLabel class="isc-tip-name" :type-id="item.typeID" :name="item.name" :icon="false" />
        <span class="isc-tip-count num" :class="`is-${item.state ?? 'idle'}`" :title="stateLabel(item.state)">
          <template v-if="item.have !== undefined">{{ item.have.toLocaleString('en-US') }} / </template>{{ item.need.toLocaleString('en-US') }}
          <i v-if="markOf(item.state)">{{ markOf(item.state) }}</i>
        </span>
      </div>
      <div v-for="line in group.lines" :key="line.text" class="isc-tip-row">
        <span class="isc-tip-text">{{ line.text }}</span>
        <span v-if="markOf(line.state)" class="isc-tip-count" :class="`is-${line.state}`" :title="stateLabel(line.state)"><i>{{ markOf(line.state) }}</i></span>
      </div>
    </template>
    <p v-for="note in tip.notes" :key="note.kind" class="isc-tip-note">
      <template v-if="note.access.status === 'login'">
        {{ i18n.t('industry.ready.login') }}
        <router-link v-if="note.access.link" :to="note.access.link">{{ i18n.t('industry.ready.loginAction') }}</router-link>
      </template>
      <template v-else-if="note.access.status === 'grant'">
        {{ i18n.t(`industry.ready.noData.${note.kind}`) }}
        <router-link v-if="note.access.link" :to="note.access.link">{{ i18n.t('character.grant') }}</router-link>
      </template>
      <template v-else>
        {{
          note.access.updatedAt && note.access.status === 'loaded'
            ? i18n.t(`industry.ready.readAt.${note.kind}`, { time: timeText(note.access.updatedAt) })
            : i18n.t(`industry.ready.noData.${note.kind}`)
        }}
        <button type="button" :disabled="note.access.loading" @click="emit('refresh', note.kind)">
          {{ i18n.t('character.refresh') }}
        </button>
        <span v-if="note.access.failed" role="alert">{{ i18n.t('industry.ready.failed') }}</span>
      </template>
      <template v-if="note.extra">{{ note.extra }}</template>
    </p>
    <div v-if="tip.totals" class="isc-tip-total">
      <span>{{ i18n.t('industry.tip.price') }}</span>
      <b class="num"><PriceText inline :value="tip.price" /></b>
    </div>
    <div v-if="tip.totals" class="isc-tip-total">
      <span>{{ i18n.t('industry.tip.volume') }}</span>
      <b class="num">{{ fmtVolume(tip.volume) }} m³</b>
    </div>
    <div v-if="tip.totals" class="isc-tip-actions">
      <button type="button" class="isc-tip-appraise" @click="emit('appraise')">
        {{ i18n.t('industry.tip.appraise') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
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
  color: #a9a8ac;
  white-space: nowrap;
}

.isc-tip-count i {
  margin-left: 6px;
  font-style: normal;
}

.isc-tip-count.is-ok {
  color: #8fe05a;
}

.isc-tip-count.is-missing {
  color: #ff4310;
}

.isc-tip-text {
  flex: 1;
}

.isc-tip-note {
  margin: 10px 0 0;
  font-size: var(--t-md);
  color: #a9a8ac;
}

.isc-tip-note button {
  margin-left: 6px;
  padding: 0 8px;
  border: 1px solid var(--line);
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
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

.isc-tip-close {
  margin-left: auto;
  order: 9;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}


@media (max-width: 720px) {
  .isc-tip {
    display: none;
  }
}
</style>
