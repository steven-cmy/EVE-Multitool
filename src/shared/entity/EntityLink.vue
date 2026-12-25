<template>
  <RouterLink v-if="linked" v-bind="linkAttrs" class="entity-link" @click.stop>{{
    text
  }}</RouterLink>
  <span v-else>{{ text }}</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { npcEntityName } from '@/core/sde/npcNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { intelRoute, type IntelKind } from './intelRoute';

/**
 * 全站统一的角色 / 军团 / 联盟名：点开是情报工具里的页面。
 * NPC 军团和势力按界面语言显示官方名称，玩家的用传入的原名；势力没有页面，只显示名字。
 */
const props = defineProps<{
  kind: IntelKind | 'faction';
  id: number;
  /** ESI 的名称；还没查到时显示 ID */
  name?: string;
  newTab?: boolean;
}>();

const language = useLanguageStore();
const text = computed(
  () => npcEntityName(props.id, language.getShortLocale() ?? 'en') ?? props.name ?? String(props.id),
);
const linked = computed(() => props.kind !== 'faction' && props.id > 0);
const linkAttrs = computed(() => ({
  to: intelRoute(props.kind as IntelKind, props.id),
  ...(props.newTab ? { target: '_blank', rel: 'noopener' } : {}),
}));
</script>

<style scoped>
.entity-link {
  color: inherit;
  text-decoration: none;
}
.entity-link:hover,
.entity-link:focus-visible {
  text-decoration: underline;
}
</style>
