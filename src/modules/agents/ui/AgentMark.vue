<template>
  <span class="agent-mark" role="img" :aria-label="markName(mark)" :title="title" :style="style" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AgentMark } from '../domain/data';
import { AGENT_MARK_LOOK } from './marks';
import { useAgentText } from './useAgentText';

/** 代理人种类的图标：客户端的白色图片当遮罩，填上这一种的颜色 */
const props = defineProps<{ mark: AgentMark }>();
const { markName, markTitle } = useAgentText();
const title = computed(() => markTitle(props.mark));
const style = computed(() => {
  const { url, color } = AGENT_MARK_LOOK[props.mark];
  return { backgroundColor: color, maskImage: `url("${url}")` };
});
</script>

<style scoped>
.agent-mark {
  display: inline-block;
  flex: none;
  width: 16px;
  height: 16px;
  mask-repeat: no-repeat;
  mask-position: center;
  mask-size: contain;
}
</style>
