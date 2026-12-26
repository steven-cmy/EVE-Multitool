<template>
  <!-- 指挥加成：标准加成或另一套装配提供 -->
  <details class="boost" :open="boosts.length > 0">
    <summary>
      {{ t('fitting.boosts.title') }}
      <span v-if="activeCount > 0" class="boost-count num">{{ activeCount }}</span>
    </summary>
    <div class="boost-body">
      <div
        v-for="(boost, index) in boosts"
        :key="index"
        class="boost-row"
        :class="{ 'is-off': boost.off }"
      >
        <n-checkbox
          :checked="!boost.off"
          :aria-label="labelOf(boost)"
          @update:checked="(on: boolean) => patch(index, { off: on ? undefined : true })"
        />
        <TypeImage class="boost-icon" :typeid="iconOf(boost)" />
        <div class="boost-main">
          <span class="boost-name">{{ labelOf(boost) }}</span>
          <div v-if="boost.kind === 'links'" class="boost-options">
            <n-select
              :value="boost.strength"
              :options="strengthOptions"
              size="tiny"
              class="boost-strength"
              :aria-label="t('fitting.boosts.strengthLabel')"
              @update:value="(strength: number) => patch(index, { strength })"
            />
            <n-checkbox
              size="small"
              :checked="boost.mindlink"
              @update:checked="(mindlink: boolean) => patch(index, { mindlink })"
            >
              {{ t('fitting.boosts.mindlink') }}
            </n-checkbox>
          </div>
          <div v-else class="boost-options">
            <TypeLabel
              :type-id="boost.fit.ship.type_id"
              :name="typeName(boost.fit.ship.type_id)"
              :icon="false"
              new-tab
              class="boost-hint"
            />
            <n-select
              :value="boost.skills"
              :options="skillOptions"
              size="tiny"
              class="boost-strength"
              :aria-label="t('fitting.skills.label')"
              @update:value="(skills: 'all5' | 'current') => patch(index, { skills })"
            />
            <n-button
              v-if="newerFit(boost)"
              size="tiny"
              v-tip="t('fitting.boosts.outdated')"
              @click="patch(index, { fit: newerFit(boost) })"
            >
              {{ t('fitting.boosts.update') }}
            </n-button>
          </div>
        </div>
        <button
          type="button"
          class="boost-remove"
          :aria-label="t('fitting.boosts.remove')"
          v-tip="t('fitting.boosts.remove')"
          @click="remove(index)"
        >
          ×
        </button>
      </div>

      <n-select
        :value="null"
        :options="linkOptions"
        size="small"
        filterable
        :filter="filterByName"
        class="boost-add-link"
        :placeholder="t('fitting.boosts.addLink')"
        @update:value="addLink"
      />
      <n-select
        :value="null"
        :options="sourceOptions"
        size="small"
        filterable
        :filter="filterByName"
        class="boost-add-fit"
        :placeholder="t('fitting.boosts.addFit')"
        @update:value="addFit"
      >
        <template #empty>{{ t('fitting.boosts.noFits') }}</template>
      </n-select>
      <p class="boost-hint">{{ t('fitting.boosts.hint') }}</p>
    </div>
  </details>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { filterByName } from '@/shared/names/filterByName';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Fit } from '@eveshipfit/dogma-engine';
import TypeImage from '@/shared/type/TypeImage.vue';
import { LINK_CATEGORIES, LINK_STRENGTHS } from '@/modules/fitting/domain/boosts';
import {
  withoutScenario,
  type Boost,
  type FitBoost,
  type LinkBoost,
} from '@/modules/fitting/domain/scenario';
import type { FitSource } from '@/modules/fitting/ui/useFitScenario';
import TypeLabel from '@/shared/type/TypeLabel.vue';

const props = defineProps<{
  boosts: Boost[];
  sources: FitSource[];
  typeName: (typeID: number) => string;
  /** 提供加成的装配保存过新内容时返回新的那份 */
  newerFit: (boost: FitBoost) => Fit | undefined;
}>();
const emit = defineEmits<{ update: [boosts: Boost[]] }>();
const { t } = useI18n();

const activeCount = computed(() => props.boosts.filter((boost) => !boost.off).length);

/** 每种标准加成的图标和名称：整类用指挥脉冲波，单项用对应的弹药 */
const linkInfo = computed(
  () =>
    new Map(
      LINK_CATEGORIES.flatMap((category) => [
        [
          category.key,
          {
            typeID: category.typeID,
            // 官方名字带型号（……脉冲波 I），这里指整类，去掉末尾的型号
            name: t('fitting.boosts.all', {
              name: props.typeName(category.typeID).replace(/\s*I$/, ''),
            }),
          },
        ] as const,
        ...category.links.map(
          (link) => [link.key, { typeID: link.typeID, name: props.typeName(link.typeID) }] as const,
        ),
      ]),
    ),
);

const labelOf = (boost: Boost): string =>
  boost.kind === 'links' ? (linkInfo.value.get(boost.link)?.name ?? boost.link) : boost.name;
const iconOf = (boost: Boost): number =>
  boost.kind === 'links' ? (linkInfo.value.get(boost.link)?.typeID ?? 0) : boost.fit.ship.type_id;

const strengthOptions = computed(() =>
  LINK_STRENGTHS.map((strength) => ({
    value: strength,
    label:
      strength === 0
        ? t('fitting.boosts.noShipBonus')
        : t('fitting.boosts.shipBonus', { percent: strength }),
  })),
);
const skillOptions = computed(() => [
  { value: 'all5', label: t('fitting.skills.all5') },
  { value: 'current', label: t('fitting.boosts.currentSkills') },
]);
const linkOptions = computed(() =>
  LINK_CATEGORIES.map((category) => ({
    type: 'group' as const,
    key: category.key,
    label: props.typeName(category.typeID).replace(/\s*I$/, ''),
    children: [category.key, ...category.links.map((link) => link.key)].map((key) => ({
      value: key,
      label: linkInfo.value.get(key)?.name ?? key,
    })),
  })),
);
const sourceOptions = computed(() =>
  props.sources.map((source) => ({
    value: source.key,
    label: `${source.name} · ${props.typeName(source.shipTypeID)}`,
  })),
);

const patch = (index: number, change: Partial<LinkBoost> | Partial<FitBoost>) =>
  emit(
    'update',
    props.boosts.map((boost, at) => (at === index ? ({ ...boost, ...change } as Boost) : boost)),
  );
const remove = (index: number) =>
  emit(
    'update',
    props.boosts.filter((_, at) => at !== index),
  );

const addLink = (link: string) => {
  // 沿用上一条的设置，连续添加时不用重复选
  const previous = [...props.boosts].reverse().find((boost) => boost.kind === 'links') as
    LinkBoost | undefined;
  emit('update', [
    ...props.boosts,
    {
      kind: 'links',
      link,
      strength: previous?.strength ?? 3,
      mindlink: previous?.mindlink ?? true,
    },
  ]);
};

const addFit = (key: string) => {
  const source = props.sources.find((entry) => entry.key === key);
  if (!source) {
    return;
  }
  emit('update', [
    ...props.boosts,
    {
      kind: 'fit',
      name: source.name,
      fit: JSON.parse(JSON.stringify(withoutScenario(source.fit))) as Fit,
      skills: 'all5',
      ...(source.savedId ? { savedId: source.savedId } : {}),
    },
  ]);
};
</script>

<style scoped>
.boost {
  background: var(--panel-sub);
}

.boost summary {
  padding: 7px var(--s4);
  background: var(--panel-2);
  color: var(--text);
  font-size: var(--t-md);
  cursor: pointer;
}

.boost-count {
  margin-left: var(--s2);
  color: var(--accent, #6cc5d9);
  font-size: var(--t-sm);
}

.boost-body {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s4);
}

.boost-row {
  display: flex;
  align-items: flex-start;
  gap: var(--s3);
  font-size: var(--t-sm);
}

.boost-row.is-off .boost-main,
.boost-row.is-off .boost-icon {
  opacity: 0.5;
}

.boost-icon {
  flex: none;
  width: 22px;
  height: 22px;
}

.boost-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--s1);
  min-width: 0;
}

.boost-name {
  overflow: hidden;
  color: var(--text-soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.boost-options {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s2) var(--s3);
}

.boost-strength {
  width: 130px;
}

.boost-remove {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--t-md);
  cursor: pointer;
}

.boost-remove:hover {
  color: var(--text);
}

.boost-hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
