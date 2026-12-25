<script setup lang="ts">
import { computed } from 'vue';
import LinkedText from '@/shared/link/LinkedText.vue';
import OutboundLink from '@/shared/link/OutboundLink.vue';
import { parseBio } from '../domain/bio';
import { intelRoute } from './route';

/** 角色或军团简介：用解析后的节点渲染，不使用 v-html */
const props = defineProps<{ text?: string }>();
const nodes = computed(() => parseBio(props.text));
const style = (node: { bold?: boolean; italic?: boolean; underline?: boolean; color?: string }) => ({
  color: node.color,
  fontWeight: node.bold ? '600' : undefined,
  fontStyle: node.italic ? 'italic' : undefined,
  textDecoration: node.underline ? 'underline' : undefined,
});
</script>

<template>
  <p v-if="nodes.length" class="intel-bio">
    <template v-for="(node, index) in nodes" :key="index">
      <br v-if="node.type === 'br'" />
      <span v-else-if="node.type === 'text'" :style="style(node)"
        ><LinkedText :text="node.text"
      /></span>
      <router-link
        v-else-if="node.type === 'intel'"
        :to="intelRoute(node.entity, node.id)"
        :style="style(node)"
      >
        {{ node.text }}
      </router-link>
      <OutboundLink v-else :href="node.href" :style="style(node)">{{ node.text }}</OutboundLink>
    </template>
  </p>
</template>

<style scoped>
.intel-bio {
  margin: var(--s4) 0 0;
  max-height: 240px;
  overflow-y: auto;
  overflow-wrap: anywhere;
  white-space: normal;
}
</style>
