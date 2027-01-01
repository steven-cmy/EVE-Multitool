<template>
  <div class="skills">
    <div class="skills-top">
      <div>
        <p class="skills-note">
          {{ t('fitting.skillImpact.hintShort') }}
          <HelpHint :label="$t('help.about')">
            <p v-if="hasItem">{{ t('fitting.skillImpact.percent') }}</p>
            <p>{{ t('fitting.skillImpact.hint') }}</p>
          </HelpHint>
        </p>
      </div>
      <n-button size="small" :disabled="changed.length === 0" @click="emit('reset')">
        {{ t('fitting.skillImpact.resetAll') }}
      </n-button>
    </div>

    <p v-if="error" class="skills-note is-error">{{ error }}</p>
    <p v-else-if="hasItem && !skills" class="skills-note">{{ t('fitting.loading') }}</p>
    <p v-else-if="hasItem && groups.length === 0" class="skills-note">
      {{ t('fitting.skillImpact.none') }}
    </p>
    <section v-for="group in groups" :key="group.key" class="skills-group" :data-group="group.key">
      <header v-if="group.key !== 'changed'" class="skills-head">
        <b>{{ t(`fitting.skillImpact.groups.${group.key}`) }}</b>
        <span class="skills-values">
          <span v-for="value in group.values" :key="value.key">
            {{ value.label }} <span class="num">{{ value.text }}</span>
          </span>
        </span>
      </header>
      <div
        v-for="row in group.rows"
        :key="row.typeID"
        class="skills-row"
        :class="{ 'is-changed': row.typeID in overrides }"
      >
        <TypeLabel class="skills-name" :type-id="row.typeID" :name="typeName(row.typeID)" />
        <span class="skills-effect">
          <span v-for="effect in row.effects" :key="effect.key">
            {{ effect.label }} <span class="num">{{ effect.text }}</span>
          </span>
        </span>
        <!-- 没改过时也占着位置，改动时这一行不会移位 -->
        <n-button
          class="skills-reset"
          size="tiny"
          quaternary
          @click="emit('level', row.typeID, baseOf(row.typeID))"
        >
          {{ t('fitting.skillImpact.reset') }} <span class="num">{{ baseOf(row.typeID) }}</span>
        </n-button>
        <n-radio-group
          class="skills-levels"
          size="small"
          :value="levelOf(row.typeID)"
          :aria-label="`${t('fitting.skillImpact.level')} · ${typeName(row.typeID)}`"
          @update:value="(level: number) => emit('level', row.typeID, level)"
        >
          <n-radio-button v-for="level in LEVELS" :key="level" :value="level">
            {{ level }}
          </n-radio-button>
        </n-radio-group>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onMounted, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getDogmaAttributes,
  getDogmaUnits,
  pickText,
  type SdeDogmaAttribute,
  type SdeDogmaUnit,
} from '@/core/sde';
import { formatAttributeValue } from '@/core/sde/format';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { AffectingSkill, SkillEffect } from '@/modules/fitting/domain/engine/skillImpact';
import { SKILL_GROUPS, skillGroupOf } from '@/modules/fitting/domain/skillGroups';

/** 影响一件装备的技能，按影响的内容分组；可以临时改等级 */
const props = defineProps<{
  /** 没有选装备时只显示临时改过的技能 */
  hasItem: boolean;
  skills?: AffectingSkill[];
  error?: string;
  /** 角色（或技能设置）原来的等级 */
  base: Record<number, number>;
  /** 临时改成的等级 */
  overrides: Record<number, number>;
  typeName: (typeID: number) => string;
}>();
const emit = defineEmits<{ level: [typeID: number, level: number]; reset: [] }>();

const LEVELS = [0, 1, 2, 3, 4, 5];
const { t } = useI18n();
const languages = useLanguageStore();
const lang = computed(() => languages.getShortLocale() ?? 'en');

const attributes = shallowRef(new Map<number, SdeDogmaAttribute>());
const units = shallowRef(new Map<number, SdeDogmaUnit>());
onMounted(async () => {
  [attributes.value, units.value] = await Promise.all([
    getDogmaAttributes().catch(() => new Map()),
    getDogmaUnits().catch(() => new Map()),
  ]);
});

const baseOf = (typeID: number) => props.base[typeID] ?? 0;
const levelOf = (typeID: number) => props.overrides[typeID] ?? baseOf(typeID);
const changed = computed(() => Object.keys(props.overrides).map(Number));

const labelOf = (attributeID: number): string | undefined => {
  const attribute = attributes.value.get(attributeID);
  return attribute?.published ? pickText(attribute.displayName, lang.value) : undefined;
};
const valueText = (attributeID: number, value: number): string => {
  const unitID = attributes.value.get(attributeID)?.unitID;
  const unit = pickText(units.value.get(unitID ?? -1)?.displayName, lang.value);
  return formatAttributeValue(value, unitID, lang.value, unit).text;
};
const percent = computed(
  () =>
    new Intl.NumberFormat(lang.value, {
      style: 'percent',
      signDisplay: 'exceptZero',
      maximumFractionDigits: 1,
    }),
);
/** 现在的等级相对 0 级带来的变化 */
const effectText = ({ attributeID, value, without }: SkillEffect): string =>
  without === 0 && value !== 0
    ? valueText(attributeID, value)
    : percent.value.format(without === 0 ? 0 : value / without - 1);

interface Entry {
  key: string;
  label: string;
  text: string;
}
interface Group {
  key: string;
  rows: { typeID: number; effects: Entry[] }[];
  values: Entry[];
}

const impactGroups = computed((): Group[] =>
  SKILL_GROUPS.flatMap((key) => {
    const values = new Map<string, Entry>();
    const rows = (props.skills ?? []).flatMap((skill) => {
      const effects = skill.effects.flatMap((effect) => {
        const label = labelOf(effect.attributeID);
        if (skillGroupOf(effect.attributeID) !== key || !label) {
          return [];
        }
        const id = `${effect.on}-${effect.attributeID}`;
        values.set(id, { key: id, label, text: valueText(effect.attributeID, effect.value) });
        return [{ key: id, label, text: effectText(effect) }];
      });
      return effects.length > 0 ? [{ typeID: skill.typeID, effects }] : [];
    });
    rows.sort((a, b) =>
      props.typeName(a.typeID).localeCompare(props.typeName(b.typeID), lang.value),
    );
    return rows.length > 0 ? [{ key, rows, values: [...values.values()] }] : [];
  }),
);
const groups = computed((): Group[] => {
  if (props.hasItem) {
    return impactGroups.value;
  }
  const rows = changed.value.map((typeID) => ({ typeID, effects: [] }));
  return rows.length > 0 ? [{ key: 'changed', rows, values: [] }] : [];
});
</script>

<style scoped>
.skills {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  max-height: min(70vh, 640px);
  overflow-y: auto;
  font-size: var(--t-md);
}

.skills-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--s5);
}

.skills-note {
  margin: 0;
  color: var(--muted);
}

.skills-note.is-error {
  color: var(--danger);
}

.skills-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 2px var(--s5);
  padding: 4px var(--s4);
  background: var(--panel-2);
}

.skills-values {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s5);
  color: var(--text-soft);
  font-size: var(--t-sm);
}

.skills-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 2px var(--s4);
  padding: 4px var(--s4);
  border-bottom: 1px solid var(--line-soft);
}

.skills-row.is-changed {
  box-shadow: inset 2px 0 0 var(--warn);
}

.skills-effect {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s4);
  color: var(--text-soft);
  font-size: var(--t-sm);
}

.skills-row:not(.is-changed) .skills-reset {
  visibility: hidden;
}

.skills-reset .num {
  margin-left: 4px;
}

.skills-levels :deep(.n-radio-button) {
  padding: 0 8px;
}

@media (max-width: 600px) {
  .skills-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .skills-reset {
    grid-row: 1;
    grid-column: 2;
  }
}
</style>
