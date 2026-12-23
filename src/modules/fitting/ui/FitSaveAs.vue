<template>
  <n-modal
    :show="show"
    preset="card"
    :title="i18n.t('fitting.character.saveAs')"
    class="fw-modal"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <div class="fsa">
      <n-input
        v-model:value="saveName"
        size="small"
        :maxlength="FITTING_LIMITS.name"
        :placeholder="i18n.t('fitting.character.name')"
      />
      <n-select v-model:value="target" size="small" :options="options" :disabled="busy" />

      <p v-if="section?.needsLogin" class="fsa-note is-error">
        {{ i18n.t('fitting.character.needsLogin') }}
        <RouterLink :to="grantRoute(section)">{{ i18n.t('sso.relogin') }}</RouterLink>
      </p>
      <p v-else-if="section && !section.canWrite" class="fsa-note">
        {{ i18n.t('fitting.character.needWrite') }}
        <RouterLink
          class="fsa-grant"
          :to="grantRoute(section, [SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE])"
          >{{ i18n.t('character.grant') }}</RouterLink
        >
      </p>
      <template v-else-if="section">
        <p class="fsa-note">{{ i18n.t('fitting.character.content') }}</p>
        <p v-if="mutated > 0" class="fsa-note is-error">
          {{ i18n.t('fitting.character.mutated', { count: mutated }) }}
        </p>
      </template>
      <p v-if="error" class="fsa-note is-error" role="alert">{{ error }}</p>

      <n-button
        class="fsa-save"
        size="small"
        type="primary"
        :loading="busy"
        :disabled="!saveName.trim() || (section !== undefined && !section.canWrite)"
        @click="emit('save', target, saveName)"
        >{{ i18n.t('fitting.editor.save') }}</n-button
      >
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { FITTING_LIMITS } from '@/core/esi/fittings';
import { SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE } from '@/core/esi/scopes';
import { grantRoute } from '@/modules/fitting/ui/esiGrant';
import type { EsiFitSection, SaveTarget } from '@/modules/fitting/ui/useFitEsi';

/** 另存为：选名称和位置（某个角色，或浏览器本地） */

const props = defineProps<{
  show: boolean;
  name: string;
  sections: EsiFitSection[];
  /** 当前装配所在的角色，默认选它 */
  characterId?: number;
  /** 突变装备和无人机的件数 */
  mutated: number;
  busy: boolean;
  error?: string;
}>();
const emit = defineEmits<{
  'update:show': [value: boolean];
  save: [target: SaveTarget, name: string];
}>();

const i18n = useI18n();
const saveName = ref('');
const target = ref<SaveTarget>('local');

const options = computed(() => [
  ...props.sections.map((entry) => ({ value: entry.id as SaveTarget, label: entry.name })),
  { value: 'local' as SaveTarget, label: i18n.t('fitting.character.local') },
]);
const section = computed(() => props.sections.find((entry) => entry.id === target.value));

watch(
  () => props.show,
  (show) => {
    if (show) {
      saveName.value = props.name;
      target.value =
        props.sections.find((entry) => entry.id === props.characterId)?.id ??
        props.sections[0]?.id ??
        'local';
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.fsa {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.fsa-note {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}

.fsa-note.is-error {
  color: #ff8a80;
}

.fsa-save {
  align-self: flex-start;
}
</style>
