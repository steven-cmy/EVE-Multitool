<template>
  <div v-if="groups.length > 0" class="bonus-groups">
    <section v-for="group in groups" :key="group.key" class="bonus-group">
      <h3 class="bonus-title">
        <i18n-t v-if="group.typeID" keypath="types.attributes.perLevel" tag="span">
          <template #skill>
            <TypeLabel :type-id="group.typeID" :name="group.title" :icon="false" />
          </template>
        </i18n-t>
        <span v-else>{{ group.title }}</span>
      </h3>
      <p v-for="row in group.rows" :key="row.key" class="bonus-row">
        <span v-if="row.value" class="bonus-value num">{{ row.value }}</span>
        <EveHtml v-if="row.html" :text="row.html" class="bonus-text" />
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getType,
  pickLocale,
  pickText,
  type SdeBonusEntry,
  type SdeDogmaUnit,
  type SdeTypeBonus,
} from '@/core/sde';
import { formatAttributeValue } from '@/core/sde/format';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import EveHtml from '@/shared/ui/EveHtml.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';

const props = defineProps<{
  bonus?: SdeTypeBonus;
  units?: Map<number, SdeDogmaUnit>;
}>();

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

const KNOWN_KEYS = new Set(['typeID', 'types', 'roleBonuses', 'miscBonuses']);
const warnedKeys = new Set<string>();

interface BonusRow {
  key: string;
  value?: string;
  html?: string;
}

interface BonusGroup {
  key: string;
  typeID?: number;
  title: string;
  rows: BonusRow[];
}

const skillNames = ref<Map<number, string>>(new Map());

const unitName = (unitID?: number): string | undefined => {
  if (!unitID) {
    return undefined;
  }
  return pickText(props.units?.get(unitID)?.displayName, uiLang.value);
};

const toRow = (entry: SdeBonusEntry, prefix: string, index: number): BonusRow => {
  const html = pickText(entry.bonusText, uiLang.value);
  const hasBonus = typeof entry.bonus === 'number' && Number.isFinite(entry.bonus);
  return {
    key: `${prefix}-${index}`,
    value: hasBonus
      ? formatAttributeValue(entry.bonus!, entry.unitID, uiLang.value, unitName(entry.unitID)).text
      : undefined,
    html,
  };
};

const skillTitle = (skillID: number): string =>
  skillNames.value.get(skillID) ?? `#${skillID}`;

const groups = computed<BonusGroup[]>(() => {
  const bonus = props.bonus;
  if (!bonus) {
    return [];
  }

  const result: BonusGroup[] = [];

  for (const group of bonus.types ?? []) {
    if (!group.bonuses?.length) {
      continue;
    }
    result.push({
      key: `skill-${group.typeID}`,
      typeID: group.typeID,
      title: skillTitle(group.typeID),
      rows: group.bonuses.map((entry, index) => toRow(entry, `skill-${group.typeID}`, index)),
    });
  }

  if (bonus.roleBonuses?.length) {
    result.push({
      key: 'role',
      title: i18n.t('types.attributes.roleBonuses'),
      rows: bonus.roleBonuses.map((entry, index) => toRow(entry, 'role', index)),
    });
  }

  if (bonus.miscBonuses?.length) {
    result.push({
      key: 'misc',
      title: i18n.t('types.attributes.miscBonuses'),
      rows: bonus.miscBonuses.map((entry, index) => toRow(entry, 'misc', index)),
    });
  }

  // 未知数组键：显示原文并 warn 一次
  for (const [key, value] of Object.entries(bonus)) {
    if (KNOWN_KEYS.has(key) || !Array.isArray(value)) {
      continue;
    }
    if (!warnedKeys.has(key)) {
      warnedKeys.add(key);
      console.warn('[typeBonus] unknown bonus group key:', key);
    }
    result.push({
      key: `unknown-${key}`,
      title: key,
      rows: (value as SdeBonusEntry[]).map((entry, index) => ({
        key: `unknown-${key}-${index}`,
        html: pickText(entry.bonusText, uiLang.value),
      })),
    });
  }

  return result;
});

const loadSkillNames = async () => {
  const ids = (props.bonus?.types ?? []).map((group) => group.typeID);
  if (ids.length === 0) {
    skillNames.value = new Map();
    return;
  }
  const types = await Promise.all(ids.map((id) => getType(id)));
  skillNames.value = new Map(
    types
      .filter((type): type is NonNullable<typeof type> => Boolean(type))
      .map((type) => [type.typeID, pickLocale(type.name, lang.value)]),
  );
};

watch(
  [() => props.bonus, lang],
  () => {
    void loadSkillNames();
  },
  { immediate: true },
);
</script>

<style scoped>
.bonus-groups {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.bonus-title {
  margin: 0 0 var(--s2);
  font-size: 1em;
  font-weight: 700;
  color: var(--text);
}

.bonus-row {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0 0 var(--s1, 4px);
  padding-left: var(--s4);
}

.bonus-value {
  flex: none;
  color: var(--text);
  font-weight: 600;
}

.bonus-text {
  min-width: 0;
  color: var(--text-soft);
}

.bonus-text :deep(a) {
  color: var(--accent);
}
</style>
