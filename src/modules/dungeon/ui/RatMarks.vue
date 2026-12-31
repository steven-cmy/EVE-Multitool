<template>
  <span v-if="marks.length || calls" class="marks">
    <span
      v-for="mark in marks"
      :key="mark.code"
      v-tip="describe(mark)"
      class="mark"
      :class="{ some: mark.some }"
      :style="{ background: ABILITY_LOOK[mark.code].color }"
      :data-test="`mark-${mark.code}`"
      ><img :src="abilityIcon(mark.code)" :alt="abilityName(mark.code)" loading="lazy"
    /></span>
    <span v-if="calls" v-tip="calls" class="mark calls" role="img" data-test="mark-wave"
      ><n-icon :component="X"
    /></span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { X } from '@vicons/tabler';
import { useI18n } from 'vue-i18n';
import { vTip } from '@/shared/ui/tip';
import { callsWave, type Mark, marksOf, type Rat } from '../domain/spawns';
import { ABILITY_LOOK, abilityIcon } from './abilityLook';
import { useRatText } from './useRatText';

/** 特殊标记：每种能力一个图标，悬停写强度、距离、几率、持续时间；打它会刷下一波的画红叉 */
const props = defineProps<{ rats: readonly Rat[] }>();
const { t } = useI18n();
const { ability, abilityName, trigger } = useRatText(() => undefined);
const marks = computed(() => marksOf(props.rats));
const calls = computed(() => {
  const rat = props.rats.find(callsWave);
  return rat && trigger(rat.trigger!);
});
const describe = ({ code, some, abilities }: Mark) =>
  [...abilities.map((one) => ability(code, one)), ...(some ? [t('dungeon.rats.some')] : [])].join(
    '\n',
  );
</script>

<style scoped>
.marks {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
}
.mark {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  background: var(--panel-inset);
  border: 1px solid var(--line);
}
.mark img {
  width: 100%;
  height: 100%;
}
.some {
  border-style: dashed;
  border-color: var(--text-soft);
}
.calls {
  font-size: 16px;
  color: #ff5a4f;
}
</style>
