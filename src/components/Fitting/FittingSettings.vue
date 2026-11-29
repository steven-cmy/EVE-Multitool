<template>
  <div class="settings">
    <details class="settings-block" open>
      <summary>{{ i18n.t('fitting.skills.label') }}</summary>
      <div class="settings-body">
        <n-radio-group :value="skillStore.preset" size="small" @update:value="skillStore.setPreset">
          <n-radio-button value="all0">{{ i18n.t('fitting.skills.all0') }}</n-radio-button>
          <n-radio-button value="all5">{{ i18n.t('fitting.skills.all5') }}</n-radio-button>
          <n-radio-button value="custom">{{ i18n.t('fitting.skills.custom') }}</n-radio-button>
        </n-radio-group>

        <div class="settings-esi">
          <n-input
            v-model:value="esiToken"
            size="tiny"
            type="password"
            :placeholder="i18n.t('fitting.editor.esi.token')"
          />
          <n-input-number
            v-model:value="esiCharacterID"
            size="tiny"
            :show-button="false"
            :placeholder="i18n.t('fitting.editor.esi.character')"
          />
          <n-button size="tiny" :loading="esiLoading" @click="importEsiSkills">
            {{ i18n.t('fitting.skills.importEsi') }}
          </n-button>
          <span v-if="esiMessage" class="settings-hint">{{ esiMessage }}</span>
        </div>

        <div v-if="skillStore.preset === 'custom'" class="settings-skills">
          <n-input v-model:value="skillQuery" size="small" :placeholder="i18n.t('fitting.skills.search')" />
          <div class="settings-skill-list">
            <div v-for="skill in filteredSkills" :key="skill.typeID" class="settings-skill-row">
              <span>{{ skill.name }}</span>
              <n-input-number
                :value="levelOf(skill.typeID)"
                :min="0"
                :max="5"
                size="tiny"
                @update:value="(value: number | null) => skillStore.setLevel(skill.typeID, value ?? 0)"
              />
            </div>
          </div>
        </div>
      </div>
    </details>

    <details class="settings-block">
      <summary>{{ i18n.t('fitting.conditions.title') }}</summary>
      <div class="settings-body">
        <label class="settings-field">
          <span>{{ i18n.t('fitting.conditions.damage') }}</span>
          <n-select
            :value="damagePreset"
            :options="damageOptions"
            size="small"
            @update:value="setDamagePreset"
          />
        </label>

        <label v-for="type in DAMAGE_KEYS" :key="type" class="settings-field">
          <span>
            {{ i18n.t(`fitting.conditions.${type}`) }}
            {{ Math.round((damage[type] ?? 0) * 100) }}%
          </span>
          <n-slider
            :value="Math.round((damage[type] ?? 0) * 1000)"
            :min="0"
            :max="1000"
            :step="10"
            @update:value="(value: number) => setDamageShare(type, value / 10)"
          />
        </label>

        <label class="settings-field is-row">
          <span>{{ i18n.t('fitting.conditions.reactive') }}</span>
          <n-switch v-model:value="reactiveAdapt" size="small" />
        </label>

        <label class="settings-field">
          <span>{{ i18n.t('fitting.conditions.security') }}</span>
          <n-select v-model:value="security" :options="securityOptions" size="small" />
        </label>

        <label class="settings-field">
          <span>{{ i18n.t('fitting.conditions.sideEffects') }}</span>
          <n-input v-model:value="sideEffectText" size="small" placeholder="2735, 2745" />
          <small class="settings-hint">{{ i18n.t('fitting.conditions.sideEffectsHint') }}</small>
        </label>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { fetchCharacterSkills, esiSkillsToLevels } from '@/api/esi/character';
import { getSearchRowMap } from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useSkillStore } from '@/stores/SkillStore';
import type { Conditions } from './useConditions';

const props = defineProps<{ conditions: Conditions }>();

// 解构出 ref，模板里才能直接 v-model（不会触发"修改 prop"的 lint）
const { damagePreset, damage, reactiveAdapt, security, sideEffectText, setDamagePreset, setDamageShare } =
  props.conditions;

const DAMAGE_KEYS = ['em', 'thermal', 'kinetic', 'explosive'] as const;

const i18n = useI18n();
const langStore = useLanguageStore();
const skillStore = useSkillStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const skillQuery = ref('');
const skillNames = ref<Map<number, string>>(new Map());
const esiToken = ref('');
const esiCharacterID = ref<number | null>(null);
const esiLoading = ref(false);
const esiMessage = ref<string>();

const damageOptions = computed(() =>
  ['uniform', 'em', 'thermal', 'kinetic', 'explosive', 'custom'].map((key) => ({
    value: key,
    label: i18n.t(`fitting.conditions.${key}`),
  })),
);

const securityOptions = computed(() =>
  [
    ['high_sec', 'high'],
    ['low_sec', 'low'],
    ['null_sec', 'null'],
    ['wormhole', 'wormhole'],
  ].map(([value, key]) => ({ value, label: i18n.t(`fitting.conditions.${key}`) })),
);

const filteredSkills = computed(() => {
  const query = skillQuery.value.trim().toLowerCase();
  return skillStore.skillIDs
    .map((id) => ({ typeID: id, name: skillNames.value.get(id) ?? String(id) }))
    .filter((row) => !query || row.name.toLowerCase().includes(query))
    .slice(0, 40);
});

const levelOf = (skillID: number): number => skillStore.custom[skillID] ?? 0;

const importEsiSkills = async () => {
  if (!esiToken.value.trim() || !esiCharacterID.value) {
    esiMessage.value = i18n.t('fitting.editor.esi.needInput');
    return;
  }
  esiLoading.value = true;
  esiMessage.value = undefined;
  try {
    const skills = await fetchCharacterSkills(esiCharacterID.value, esiToken.value);
    const levels = esiSkillsToLevels(skills);
    skillStore.setSkills(levels);
    esiMessage.value = i18n.t('fitting.skills.imported', { count: Object.keys(levels).length });
  } catch (err) {
    esiMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    esiLoading.value = false;
  }
};

onMounted(async () => {
  await skillStore.ensureSkillIDs().catch(() => undefined);
  try {
    const rows = await getSearchRowMap();
    const names = new Map<number, string>();
    for (const id of skillStore.skillIDs) {
      const row = rows.get(id);
      if (row) {
        names.set(id, lang.value === 'zh' ? row[2] || row[1] : row[1] || row[2]);
      }
    }
    skillNames.value = names;
  } catch {
    // 名称加载失败时退回 typeID
  }
});
</script>

<style scoped>
.settings {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.settings-block {
  background: var(--panel-sub);
}

.settings-block summary {
  padding: 7px var(--s4);
  background: var(--panel-2);
  color: var(--text);
  font-size: var(--t-md);
  cursor: pointer;
}

.settings-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  padding: var(--s4);
}

.settings-field {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  color: var(--muted);
  font-size: var(--t-sm);
}

.settings-field.is-row {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.settings-hint {
  color: var(--muted);
  font-size: var(--t-xs);
}

.settings-esi {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

.settings-skill-list {
  max-height: 220px;
  overflow-y: auto;
  border: 1px solid var(--line);
}

.settings-skill-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  padding: var(--s1) var(--s3);
  border-top: 1px solid var(--line-soft);
  color: var(--text-soft);
  font-size: var(--t-sm);
}

.settings-skill-row:first-child {
  border-top: 0;
}
</style>
