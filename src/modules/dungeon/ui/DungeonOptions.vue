<template>
  <HudPanel data-test="dungeon-options">
    <fieldset>
      <legend>{{ $t('dungeon.options.kinds') }}</legend>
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
      <p v-if="kinds.some(([kind]) => kind === 'spawn')" class="muted" data-test="spawn-note">
        {{ $t('dungeon.spawnNote') }}
      </p>
    </fieldset>
    <n-checkbox v-model:checked="rings" data-test="rings">{{
      $t('dungeon.options.rings')
    }}</n-checkbox>
    <n-checkbox v-model:checked="unseen" data-test="unseen">{{
      $t('dungeon.options.unseen')
    }}</n-checkbox>
  </HudPanel>
</template>

<script setup lang="ts">
import HudPanel from '@/shared/hud/HudPanel.vue';
import type { Kind } from '../domain/data';
import KindIcon from './KindIcon.vue';

/** 图上画哪些东西 */
defineProps<{ kinds: readonly (readonly [Kind, number])[] }>();
const hidden = defineModel<ReadonlySet<Kind>>('hidden', { required: true });
const rings = defineModel<boolean>('rings', { required: true });
const unseen = defineModel<boolean>('unseen', { required: true });
const toggle = (kind: Kind, on: boolean) => {
  const next = new Set(hidden.value);
  if (on) next.delete(kind);
  else next.add(kind);
  hidden.value = next;
};
</script>

<style scoped>
p {
  max-width: 260px;
  margin: var(--s1) 0 0;
  font-size: var(--t-sm);
}
.icon {
  margin-right: var(--s1);
  vertical-align: -3px;
}
</style>
