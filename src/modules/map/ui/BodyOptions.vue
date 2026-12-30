<template>
  <HudPanel data-test="body-options">
    <fieldset>
      <legend>{{ $t('map.local.tabs.list') }}</legend>
      <div class="checks">
        <n-checkbox
          v-for="[kind, count] in kinds"
          :key="kind"
          :checked="!hidden.has(kind)"
          :data-test="`kind-${kind}`"
          @update:checked="(on: boolean) => toggle(kind, on)"
          >{{ $t(`map.local.kind.${kind}`) }} {{ count }}</n-checkbox
        >
      </div>
    </fieldset>
    <n-checkbox v-model:checked="labels" data-test="body-labels">{{
      $t('map.local.labels')
    }}</n-checkbox>
    <n-checkbox v-model:checked="agentNotes" data-test="agent-notes">{{
      $t('agents.map.toggle')
    }}</n-checkbox>
    <n-checkbox v-model:checked="lineColors" data-test="line-colors">{{
      $t('map.local.lineColors')
    }}</n-checkbox>
    <n-checkbox v-model:checked="otherSystems" data-test="other-systems">{{
      $t('map.local.otherSystems')
    }}</n-checkbox>
    <QualityOptions v-if="quality" v-model="quality" :still="still" />
  </HudPanel>
</template>

<script setup lang="ts">
import type { BodyKind } from '../domain/systemBodies';
import type { SavedQuality } from '@/shared/quality/quality';
import HudPanel from '@/shared/hud/HudPanel.vue';
import QualityOptions from '@/shared/quality/QualityOptions.vue';

/** 星系内地图画哪些实体、写不写名称和代理人数量、连线用什么颜色 */
defineProps<{
  /** 这个星系有的种类和数量 */
  kinds: readonly (readonly [BodyKind, number])[];
  /** 系统设了减少动态效果 */
  still?: boolean;
}>();
const hidden = defineModel<ReadonlySet<BodyKind>>('hidden', { required: true });
const labels = defineModel<boolean>('labels', { required: true });
const agentNotes = defineModel<boolean>('agentNotes', { required: true });
const lineColors = defineModel<boolean>('lineColors', { required: true });
/** 背景里的其他星系 */
const otherSystems = defineModel<boolean>('otherSystems', { required: true });
/** 模型的画质；没有打包好的模型时不给 */
const quality = defineModel<SavedQuality>('quality');
const toggle = (kind: BodyKind, on: boolean) => {
  const next = new Set(hidden.value);
  if (on) next.delete(kind);
  else next.add(kind);
  hidden.value = next;
};
</script>
