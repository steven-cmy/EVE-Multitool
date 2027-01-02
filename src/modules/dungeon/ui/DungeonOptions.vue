<template>
  <HudPanel data-test="dungeon-options">
    <fieldset>
      <legend>
        {{ $t('dungeon.options.kinds') }}
        <HelpHint :label="$t('dungeon.help')">
          <p>{{ $t('dungeon.legend') }}</p>
          <p>{{ $t('dungeon.spawnNote') }}</p>
          <p>{{ $t('dungeon.spawn.basis') }}</p>
        </HelpHint>
      </legend>
      <div class="checks">
        <n-checkbox
          v-for="[kind, count] in kinds"
          :key="kind"
          :checked="!hidden.has(kind)"
          :data-test="`kind-${kind}`"
          @update:checked="(on: boolean) => toggle(kind, on)"
        >
          <KindIcon :kind="kind" class="icon" />{{ $t(`dungeon.kind.${kind}`) }} {{ count }}
        </n-checkbox>
      </div>
    </fieldset>
    <n-checkbox v-model:checked="rings" data-test="rings">{{
      $t('dungeon.options.rings')
    }}</n-checkbox>
    <div>
      <n-checkbox v-model:checked="scenery" data-test="scenery">{{
        $t('dungeon.options.scenery')
      }}</n-checkbox>
      <HelpHint :label="$t('dungeon.help')">{{ $t('dungeon.options.sceneryNote') }}</HelpHint>
    </div>
    <n-checkbox v-model:checked="unseen" data-test="unseen">{{
      $t('dungeon.options.unseen')
    }}</n-checkbox>
    <div v-if="hasModels">
      <n-checkbox v-model:checked="models" data-test="models">{{
        $t('dungeon.options.models')
      }}</n-checkbox>
      <HelpHint :label="$t('dungeon.help')">{{ $t('dungeon.options.modelsNote') }}</HelpHint>
    </div>
    <QualityOptions
      v-if="hasModels && models && tunable"
      v-model="quality"
      :still="still"
      :without="['boards']"
    />
  </HudPanel>
</template>

<script setup lang="ts">
import HudPanel from '@/shared/hud/HudPanel.vue';
import type { SavedQuality } from '@/shared/quality/quality';
import QualityOptions from '@/shared/quality/QualityOptions.vue';
import HelpHint from '@/shared/ui/HelpHint.vue';
import type { Kind } from '../domain/data';
import KindIcon from './KindIcon.vue';

/** 图上画哪些东西 */
defineProps<{
  kinds: readonly (readonly [Kind, number])[];
  /** 后端能提供模型 */
  hasModels: boolean;
  /** 有画质可选 */
  tunable: boolean;
  still: boolean;
}>();
const hidden = defineModel<ReadonlySet<Kind>>('hidden', { required: true });
const rings = defineModel<boolean>('rings', { required: true });
const scenery = defineModel<boolean>('scenery', { required: true });
const unseen = defineModel<boolean>('unseen', { required: true });
const models = defineModel<boolean>('models', { required: true });
const quality = defineModel<SavedQuality>('quality', { required: true });
const toggle = (kind: Kind, on: boolean) => {
  const next = new Set(hidden.value);
  if (on) next.delete(kind);
  else next.add(kind);
  hidden.value = next;
};
</script>

<style scoped>
.icon {
  margin-right: var(--s1);
  vertical-align: -3px;
}
</style>
