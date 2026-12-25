<script setup lang="ts">
/**
 * 示意图下方的开工条件栏：四项各写明满足、缺少还是没有数据，兼作连线图例；
 * 点一项展开说明。窄屏不显示示意图，也靠它看缺什么。
 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useTypeNames } from '@/shared/type/useTypeNames';
import type { JobReadiness, ReadyKind } from '@/modules/industry/store/useJobReadiness';
import { combineStates, type ReadyState } from '@/modules/industry/domain/readiness';
import type { SchematicRow } from '../IndustrySchematic.vue';
import { KINDS_OF, blueprintGroup, jobGroup, materialGroup, notesFor, schematicStates, skillGroup } from './readyGroups';
import SchematicTipBody, { type TipContent, type TipGroup } from './SchematicTipBody.vue';

const props = defineProps<{ rows: SchematicRow[]; readiness: JobReadiness }>();
const i18n = useI18n();
const { nameOf } = useTypeNames();

type Key = 'skills' | 'materials' | 'blueprint' | 'job';
interface Item {
  key: Key;
  label: string;
  state: ReadyState;
  groups: TipGroup[];
  kinds: readonly ReadyKind[];
}
const items = computed<Item[]>(() => {
  const ready = props.readiness;
  const states = schematicStates(props.rows, ready);
  const materialRows = props.rows.filter((row) => row.icon !== 'blueprint');
  const materials = materialRows.flatMap((row) => materialGroup(row, ready) ?? []);
  const blueprint = blueprintGroup(ready, i18n.t);
  const list: Item[] = [
    { key: 'skills', label: i18n.t('industry.ready.skills'), state: states.skills, groups: [skillGroup(ready, nameOf, i18n.t)], kinds: ['skills'] },
  ];
  if (materials.length > 0) {
    const state = combineStates(materialRows.map((row) => states.rows[row.key] ?? 'idle'));
    list.push({ key: 'materials', label: i18n.t('industry.materials'), state, groups: materials, kinds: KINDS_OF.material });
  }
  if (blueprint) list.push({ key: 'blueprint', label: i18n.t('industry.ready.blueprint'), state: states.blueprint, groups: [blueprint], kinds: KINDS_OF.product });
  list.push({ key: 'job', label: i18n.t('industry.ready.job'), state: states.job, groups: [jobGroup(ready, i18n.t)], kinds: KINDS_OF.job });
  return list;
});
const missingCount = (item: Item) => item.groups.flatMap((group) => group.items).filter((entry) => entry.state === 'missing').length;
const stateText = (item: Item) => {
  if (item.state === 'idle') return '—';
  const text = i18n.t(`industry.ready.state.${item.state}`);
  const count = item.state === 'missing' ? missingCount(item) : 0;
  return count > 0 ? `${text} ${count}` : text;
};

const loginLink = computed(() => props.readiness.access.skills.link);

const opened = ref<Key>();
const content = computed<TipContent | undefined>(() => {
  const item = items.value.find((entry) => entry.key === opened.value);
  return item && { groups: item.groups, price: 0, volume: 0, totals: false, notes: notesFor(item.kinds, props.readiness, i18n.t) };
});
</script>

<template>
  <section v-if="readiness.active" class="rdb">
    <p v-if="readiness.simulated" class="rdb-sim">
      <i class="rdb-line" />
      {{ i18n.t('industry.ready.simNote') }}
      <router-link v-if="loginLink" :to="loginLink">{{ i18n.t('industry.ready.loginAction') }}</router-link>
    </p>
    <div class="rdb-items">
      <button
        v-for="item in items"
        :key="item.key"
        type="button"
        class="rdb-item"
        :class="[`is-${item.state}`, { 'is-open': opened === item.key }]"
        :aria-expanded="opened === item.key"
        @click="opened = opened === item.key ? undefined : item.key"
      >
        <i class="rdb-line" />
        <span>{{ item.label }}</span>
        <b>{{ stateText(item) }}</b>
      </button>
    </div>
    <div v-if="content" class="rdb-detail">
      <SchematicTipBody :tip="content" @refresh="(kind: ReadyKind) => readiness.refresh(kind)" />
    </div>
  </section>
</template>

<style scoped>
.rdb {
  border: 1px solid var(--line);
  border-top: 0;
  background: var(--panel-inset);
}

.rdb-items {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 6px 8px;
}

.rdb-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 2px 10px;
  border: 1px solid transparent;
  background: none;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}

.rdb-item:hover,
.rdb-item.is-open {
  border-color: var(--line);
  background: var(--panel-sub);
}

.rdb-item b {
  font-weight: 500;
  color: var(--text-dim, #a9a8ac);
}

.rdb-item.is-missing b {
  color: #ff7a3c;
}

/* 与示意图里的连线同一种画法，兼作图例 */
.rdb-line {
  width: 26px;
  border-top: 2px dotted #77767c;
}

.rdb-item.is-ok .rdb-line {
  border-top: 2px solid #3f78c4;
}

.rdb-sim {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 8px 18px 0;
}

.rdb-sim .rdb-line,
.rdb-item.is-sim .rdb-line {
  border-top: 2px dashed #3f78c4;
}

.rdb-item.is-missing .rdb-line {
  border-top: 2px dashed #e2571c;
}

.rdb-detail {
  max-width: 580px;
  padding: 4px 18px 12px;
}
</style>
