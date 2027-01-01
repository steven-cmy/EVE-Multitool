<template>
  <div class="heat">
    <p class="heat-hint">
      {{ t('fitting.heat.hintShort') }}
      <HelpHint :label="$t('help.about')">{{ t('fitting.heat.hint') }}</HelpHint>
    </p>
    <div v-if="error" class="heat-note is-error">{{ error }}</div>
    <div v-else-if="racks.length === 0" class="heat-note">
      {{ t(loading ? 'fitting.loading' : 'fitting.heat.nothing') }}
    </div>
    <template v-else>
      <section v-for="rack in racks" :key="rack.kind" class="heat-rack" :data-rack="rack.kind">
        <h4>{{ titles[rack.kind] }}</h4>
        <div class="heat-strips">
          <div v-for="strip in stripsOf(rack)" :key="strip.label" class="heat-strip">
            <span class="heat-strip-label">{{ strip.label }}</span>
            <span
              v-for="(row, index) in strip.slots"
              :key="index"
              class="heat-slot"
              :class="{ 'is-hot': row?.overheat, 'is-moved': row && row.from !== row.to }"
              v-tip="row ? typeName(row.typeID) : t('fitting.heat.emptySlot')"
            >
              <img v-if="row" :src="iconUrl(row.typeID)" alt="" class="heat-icon" />
            </span>
          </div>
        </div>
        <p v-if="!rack.moved" class="heat-same">
          {{ t(rack.rows.some((row) => row.overheat) ? 'fitting.heat.same' : 'fitting.heat.cold') }}
        </p>
        <div class="heat-row heat-head" aria-hidden="true">
          <span></span>
          <span>{{ t('fitting.heat.module') }}</span>
          <span>{{ t('fitting.heat.slot') }}</span>
          <span>{{ t('fitting.heat.burnout') }}</span>
          <span></span>
        </div>
        <template v-for="zone in zonesOf(rack)" :key="zone.key">
          <div v-if="zone.key === 'cold'" class="heat-zone-title">
            {{ t('fitting.heat.coldZone') }}
          </div>
          <ol
            class="heat-list"
            :class="[`is-${zone.key}`, { 'is-over': isOver(rack, zone, zone.entries.length) }]"
            :data-zone="zone.key"
            @dragover.prevent="setOver(rack, zone, zone.entries.length)"
            @dragleave.self="over = undefined"
            @drop.prevent="drop"
          >
            <li
              v-for="(entry, index) in zone.entries"
              :key="entry.key"
              class="heat-row"
              :class="{
                'is-dragging': dragging?.key === entry.key,
                'is-over': zone.key === 'hot' && isOver(rack, zone, index),
              }"
              :data-slot="entry.key"
              :draggable="entry.canOverheat"
              @dragstart="start($event, rack, entry)"
              @dragend="stop"
              @dragover.prevent.stop="setOver(rack, zone, index)"
            >
              <span
                class="heat-rank num"
                v-tip="entry.canOverheat ? t('fitting.heat.drag') : undefined"
              >
                <span v-if="entry.canOverheat" class="heat-grip" aria-hidden="true">⠿</span>
                <template v-if="zone.key === 'hot' && rack.sorted">{{ index + 1 }}</template>
              </span>
              <span class="heat-name">
                <TypeLabel :type-id="entry.typeID" :name="typeName(entry.typeID)" />
                <b v-if="entry.count > 1" class="num">×{{ entry.count }}</b>
              </span>
              <span class="num heat-slots">{{ slotsOf(entry) }}</span>
              <span class="num heat-times" :class="trendOf(entry)">
                {{ minutesSeconds(entry.before)
                }}<template v-if="trendOf(entry)"> → {{ minutesSeconds(entry.after) }}</template>
              </span>
              <span class="heat-moves">
                <template v-if="entry.canOverheat">
                  <n-button
                    quaternary
                    size="tiny"
                    :disabled="zone.key === 'hot' && index === 0"
                    :aria-label="`${t('fitting.heat.moveUp')} · ${typeName(entry.typeID)}`"
                    @click="step(rack, entry, -1)"
                    >▲</n-button
                  >
                  <n-button
                    quaternary
                    size="tiny"
                    :disabled="zone.key === 'cold'"
                    :aria-label="`${t('fitting.heat.moveDown')} · ${typeName(entry.typeID)}`"
                    @click="step(rack, entry, 1)"
                    >▼</n-button
                  >
                </template>
              </span>
            </li>
            <li v-if="zone.key === 'cold' && zone.entries.length === 0" class="heat-empty">
              {{ t('fitting.heat.coldHint') }}
            </li>
          </ol>
        </template>
        <div v-if="rack.sorted" class="heat-reset">
          <n-button quaternary size="tiny" @click="emit('reset', rack.kind)">
            {{ t('fitting.heat.reset') }}
          </n-button>
        </div>
      </section>
      <p class="heat-hint">
        {{ t('fitting.heat.burnoutShort') }}
        <HelpHint :label="$t('help.calc')">{{ t('fitting.heat.burnoutHint') }}</HelpHint>
      </p>
    </template>
    <div class="heat-actions">
      <n-button
        size="small"
        type="primary"
        class="heat-apply"
        :disabled="!racks.some((rack) => rack.moved)"
        @click="emit('apply')"
      >
        {{ t('fitting.heat.apply') }}
      </n-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { vTip } from '@/shared/ui/tip';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { NButton } from 'naive-ui';
import { getImageUrl } from '@/core/images';
import { minutesSeconds } from '@/modules/fitting/domain/gameFormat';
import type { HeatRack } from '@/modules/fitting/domain/heatOrder';
import type { RackKind } from '@/modules/fitting/domain/model';
import type { HeatEntry, HeatRackView } from '@/modules/fitting/ui/useFitHeat';
import TypeLabel from '@/shared/type/TypeLabel.vue';

/** 按超载热量优化槽位顺序：每排的前后对比；拖动（或上下按钮）决定先保护谁、哪些不超载 */
const props = defineProps<{
  racks: HeatRackView[];
  loading: boolean;
  error?: string;
  titles: Record<RackKind, string>;
  typeName: (typeID: number) => string;
}>();

const emit = defineEmits<{
  /** 放到超载列表的第几位；没有位置就是放进不超载区 */
  place: [kind: HeatRack, key: string, at?: number];
  reset: [kind: HeatRack];
  apply: [];
}>();

const { t } = useI18n();

interface Zone {
  key: 'hot' | 'cold';
  entries: HeatEntry[];
}
const zonesOf = (rack: HeatRackView): Zone[] => [
  { key: 'hot', entries: rack.entries.filter((entry) => entry.overheat) },
  { key: 'cold', entries: rack.entries.filter((entry) => !entry.overheat) },
];

/** 正在拖的一项，和松手会放到的位置；只能在同一排里拖 */
const dragging = ref<{ kind: HeatRack; key: string }>();
const over = ref<{ zone: Zone['key']; at: number }>();

const start = (event: DragEvent, rack: HeatRackView, entry: HeatEntry) => {
  dragging.value = { kind: rack.kind, key: entry.key };
  // 名字是链接，清掉浏览器自动带上的网址；Firefox 要有数据才会开始拖动
  event.dataTransfer?.clearData();
  event.dataTransfer?.setData('application/x-eve-heat', entry.key);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
  }
};
const stop = () => {
  dragging.value = undefined;
  over.value = undefined;
};
const setOver = (rack: HeatRackView, zone: Zone, at: number) => {
  over.value = dragging.value?.kind === rack.kind ? { zone: zone.key, at } : undefined;
};
const isOver = (rack: HeatRackView, zone: Zone, at: number) =>
  dragging.value?.kind === rack.kind &&
  over.value?.zone === zone.key &&
  (zone.key === 'cold' || over.value.at === at);
const drop = () => {
  const [from, to] = [dragging.value, over.value];
  stop();
  const rack = from && props.racks.find((entry) => entry.kind === from.kind);
  if (!rack || !to) {
    return;
  }
  if (to.zone === 'cold') {
    emit('place', from.kind, from.key);
    return;
  }
  const old = zonesOf(rack)[0]!.entries.findIndex((entry) => entry.key === from.key);
  // 从上面拖下来时，自己先让出一位
  const at = old >= 0 && old < to.at ? to.at - 1 : to.at;
  if (at !== old) {
    emit('place', from.kind, from.key, at);
  }
};

/** 触屏和键盘：一次挪一位，超载的最后一件再往下就是不超载区 */
const step = (rack: HeatRackView, entry: HeatEntry, by: 1 | -1) => {
  const hot = zonesOf(rack)[0]!.entries;
  const at = hot.indexOf(entry);
  if (at < 0) {
    emit('place', rack.kind, entry.key, hot.length);
  } else if (at + by >= hot.length) {
    emit('place', rack.kind, entry.key);
  } else {
    emit('place', rack.kind, entry.key, at + by);
  }
};

const slotsOf = ({ from, to }: HeatEntry): string => {
  const text = (slots: number[]) => slots.map((slot) => slot + 1).join(', ');
  return text(from) === text(to) ? text(from) : `${text(from)} → ${text(to)}`;
};

const iconUrl = (id: number) => getImageUrl({ id, category: 'types', variation: 'icon', size: 32 });

const stripsOf = (rack: HeatRackView) => [
  { label: t('fitting.heat.current'), slots: rack.current },
  { label: t('fitting.heat.optimized'), slots: rack.optimized },
];

/** 显示出来的时间有变化时才标出 */
const trendOf = (row: HeatEntry): string | undefined =>
  minutesSeconds(row.before) === minutesSeconds(row.after)
    ? undefined
    : row.after > row.before
      ? 'is-better'
      : 'is-worse';
</script>

<style scoped>
.heat {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  font-size: var(--t-sm);
}

.heat-hint,
.heat-same {
  margin: 0;
  color: var(--muted);
}

.heat-note {
  display: grid;
  min-height: 160px;
  color: var(--muted);
  place-items: center;
}

.heat-note.is-error {
  color: var(--danger);
}

.heat-rack {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding-top: var(--s3);
  border-top: 1px solid var(--line-soft);
}

.heat-rack h4 {
  margin: 0;
  color: var(--text-soft);
}

.heat-strips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s5);
}

.heat-strip {
  display: flex;
  align-items: center;
  gap: 3px;
}

.heat-strip-label {
  min-width: 4em;
  color: var(--muted);
}

.heat-slot {
  width: 30px;
  height: 30px;
  flex: none;
  border: 1px solid var(--line-soft);
}

.heat-slot.is-moved {
  border-color: var(--text-soft);
}

.heat-slot.is-hot {
  box-shadow: inset 0 -3px 0 var(--danger);
}

.heat-icon {
  display: block;
  width: 100%;
  height: calc(100% - 3px);
  object-fit: contain;
}

.heat-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.heat-list.is-hot {
  min-height: 30px;
}

.heat-list.is-cold {
  background: rgba(255, 255, 255, 0.025);
}

.heat-row {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) 120px 130px 60px;
  align-items: center;
  gap: var(--s3);
  min-height: 32px;
  border-top: 1px solid var(--line-soft);
}

.heat-row[draggable='true'] {
  cursor: grab;
}

.heat-head {
  min-height: 0;
  border-top: 0;
  color: var(--muted);
}

.heat-row.is-dragging {
  opacity: 0.45;
}

/* 松手会放到这条线的位置 */
.heat-row.is-over {
  box-shadow: inset 0 2px 0 var(--text-soft);
}

.heat-list.is-hot.is-over {
  box-shadow: inset 0 -2px 0 var(--text-soft);
}

.heat-list.is-cold.is-over {
  background: rgba(255, 255, 255, 0.08);
}

.heat-zone-title {
  color: var(--muted);
}

.heat-rank {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
}

.heat-grip {
  color: var(--dim);
}

.heat-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.heat-moves {
  white-space: nowrap;
}

.heat-empty {
  padding: 8px;
  color: var(--dim);
}

.heat-reset {
  display: flex;
  justify-content: flex-end;
}

@media (max-width: 600px) {
  .heat-row {
    grid-template-columns: 32px minmax(0, 1fr) 84px 60px;
  }

  .heat-times {
    grid-row: 2;
    grid-column: 2 / 4;
  }

  .heat-head > :nth-child(4) {
    display: none;
  }
}

.is-better {
  color: var(--ok);
}

.is-worse {
  color: var(--warn);
}

.heat-actions {
  display: flex;
  justify-content: flex-end;
}
</style>
