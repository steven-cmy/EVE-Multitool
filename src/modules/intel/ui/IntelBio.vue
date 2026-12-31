<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { Pencil } from '@vicons/tabler';
import { openTextEditor } from '@/shared/eve-text/handoff';
import LinkedText from '@/shared/link/LinkedText.vue';
import OutboundLink from '@/shared/link/OutboundLink.vue';
import { parseBio } from '../domain/bio';
import { intelRoute } from './route';

/** 角色或军团简介：用解析后的节点渲染，不使用 v-html */
const props = defineProps<{ text?: string; name: string; use: 'bio' | 'corporation' }>();
const router = useRouter();
const edit = () =>
  openTextEditor(router, { markup: props.text ?? '', use: props.use, name: props.name });
const nodes = computed(() => parseBio(props.text));
const style = (node: {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
}) => ({
  color: node.color,
  fontWeight: node.bold ? '600' : undefined,
  fontStyle: node.italic ? 'italic' : undefined,
  textDecoration: node.underline ? 'underline' : undefined,
});
</script>

<template>
  <div v-if="nodes.length" class="intel-bio-box">
    <p class="intel-bio">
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
    <button
      type="button"
      class="intel-bio-edit"
      :title="$t('intel.editBio')"
      :aria-label="$t('intel.editBio')"
      @click="edit"
    >
      <n-icon :component="Pencil" />
    </button>
  </div>
</template>

<style scoped>
.intel-bio-box {
  display: flex;
  align-items: flex-start;
  gap: var(--s4);
  margin-top: var(--s4);
}
.intel-bio-edit {
  display: inline-flex;
  flex: none;
  padding: var(--s2);
  border: 0;
  background: none;
  color: var(--muted);
  font-size: 14px;
  cursor: pointer;
}
.intel-bio-edit:hover,
.intel-bio-edit:focus-visible {
  color: var(--text);
}
.intel-bio {
  flex: 1;
  min-width: 0;
  margin: 0;
  max-height: 240px;
  overflow-y: auto;
  overflow-wrap: anywhere;
  white-space: normal;
}
</style>
