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

      <n-checkbox v-if="canOverwrite" v-model:checked="overwrite" size="small" :disabled="busy"
        >{{ i18n.t('fitting.character.overwrite', { name: link?.name }) }}
        <span v-if="overwrite" class="fsa-note">{{
          i18n.t('fitting.character.overwriteNote')
        }}</span></n-checkbox
      >
      <!-- 描述只有存进游戏时才有用，默认收起 -->
      <template v-if="section">
        <button
          type="button"
          class="fsa-toggle"
          :aria-expanded="editing"
          @click="editing = !editing"
        >
          <n-icon :component="editing ? ChevronDown : ChevronRight" aria-hidden="true" />
          {{ i18n.t('fitting.character.description') }}
          <span v-if="description" :class="{ 'is-error': tooLong }"
            >{{ used }} / {{ FITTING_LIMITS.description }}</span
          >
        </button>
        <FitDescription
          v-if="editing"
          v-model:value="description"
          @open-editor="emit('openEditor', { target, name: saveName, description, overwrite })"
        />
        <p v-if="tooLong" class="fsa-note is-error" role="alert">
          {{ i18n.t('fitting.character.descriptionLong', { max: FITTING_LIMITS.description }) }}
        </p>
      </template>

      <AuthHint
        v-if="section && !section.canWrite"
        :scopes="[SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE]"
        :reason="i18n.t('fitting.auth.write')"
        :character-id="section.id"
        redirect="/fitting"
      />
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
        :disabled="!saveName.trim() || (section !== undefined && (!section.canWrite || tooLong))"
        @click="emit('save', { target, name: saveName, description, overwrite: overwriting })"
        >{{ i18n.t('fitting.editor.save') }}</n-button
      >
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ChevronDown, ChevronRight } from '@vicons/tabler';
import { FITTING_LIMITS } from '@/core/esi/fittings';
import { SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE } from '@/core/esi/scopes';
import type { EsiFitLink } from '@/modules/fitting/ui/useFitBase';
import type { EsiFitSection, SaveForm, SaveTarget } from '@/modules/fitting/ui/useFitEsi';
import AuthHint from '@/shared/auth/AuthHint.vue';
import { markupLength } from '@/shared/eve-text/format';

/** 另存为：选名称和位置（某个角色，或浏览器本地）；存进游戏时还可以写描述、覆盖原来那份 */

const FitDescription = defineAsyncComponent(() => import('./FitDescription.vue'));

const props = defineProps<{
  show: boolean;
  name: string;
  sections: EsiFitSection[];
  /** 当前装配对应的游戏内装配：默认选它的角色，带上它的描述 */
  link?: EsiFitLink;
  /** 从文本编辑器回来时，接着上次填的 */
  form?: SaveForm;
  /** 突变装备和无人机的件数 */
  mutated: number;
  busy: boolean;
  error?: string;
}>();
const emit = defineEmits<{
  'update:show': [value: boolean];
  save: [form: SaveForm];
  openEditor: [form: SaveForm];
}>();

const i18n = useI18n();
const saveName = ref('');
const target = ref<SaveTarget>('local');
/** 游戏里的原文 */
const description = ref('');
const editing = ref(false);
const overwrite = ref(false);

const options = computed(() => [
  ...props.sections.map((entry) => ({ value: entry.id as SaveTarget, label: entry.name })),
  { value: 'local' as SaveTarget, label: i18n.t('fitting.character.local') },
]);
const section = computed(() => props.sections.find((entry) => entry.id === target.value));
const canOverwrite = computed(
  () => !!section.value?.canWrite && props.link?.characterId === target.value,
);
const overwriting = computed(() => canOverwrite.value && overwrite.value);
const used = computed(() => markupLength(description.value));
const tooLong = computed(() => used.value > FITTING_LIMITS.description);

watch(
  () => props.show,
  (show) => {
    if (!show) return;
    const { form, link, sections } = props;
    saveName.value = form?.name ?? props.name;
    description.value = form?.description ?? link?.description ?? '';
    overwrite.value = form?.overwrite ?? false;
    editing.value = !!form;
    target.value =
      sections.find((entry) => entry.id === (form?.target ?? link?.characterId))?.id ??
      sections[0]?.id ??
      'local';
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

.fsa-toggle {
  display: flex;
  align-items: center;
  align-self: flex-start;
  gap: var(--s2);
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}

.fsa-toggle:hover {
  color: var(--accent);
}

.fsa-toggle span {
  color: var(--muted);
}

.fsa-toggle .is-error {
  color: #ff8a80;
}

.fsa-save {
  align-self: flex-start;
}
</style>
