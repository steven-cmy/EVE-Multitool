<template>
  <TraitList v-if="groups.length > 0" :groups="groups">
    <template #title="{ group }">
      <i18n-t v-if="group.typeID" keypath="types.attributes.perLevel" tag="span">
        <template #skill>
          <TypeLabel :type-id="group.typeID" :name="group.title!" :icon="false" />
        </template>
      </i18n-t>
      <span v-else>{{ group.title }}</span>
    </template>
  </TraitList>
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
import TraitList, { type TraitGroup, type TraitRow } from '@/shared/type/TraitList.vue';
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

const skillNames = ref<Map<number, string>>(new Map());

const unitName = (unitID?: number): string | undefined => {
  if (!unitID) {
    return undefined;
  }
  return pickText(props.units?.get(unitID)?.displayName, uiLang.value);
};

const toRow = (entry: SdeBonusEntry, prefix: string, index: number): TraitRow => {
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

const skillTitle = (skillID: number): string => skillNames.value.get(skillID) ?? `#${skillID}`;

const groups = computed<TraitGroup[]>(() => {
  const bonus = props.bonus;
  if (!bonus) {
    return [];
  }

  const result: TraitGroup[] = [];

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
