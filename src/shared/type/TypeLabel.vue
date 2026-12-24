<template>
  <component
    :is="linked ? RouterLink : 'span'"
    v-bind="linked ? linkAttrs : {}"
    class="type-label"
    :class="{ 'type-label-link': linked }"
  >
    <img v-if="showIcon && icon" :src="icon" alt="" loading="lazy" class="type-label-icon" />
    <span>{{ name }}<TypeIdTag v-if="showUnpublished && typeId > 0" :type-id="typeId" /></span>
  </component>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import { RouterLink } from 'vue-router';
import { getImageUrl } from '@/core/images';
import TypeIdTag from './TypeIdTag.vue';
import { BLUEPRINT_ICON, type TypeVariation } from './blueprintIcon';
import { SHOW_UNPUBLISHED } from './showUnpublished';

/**
 * 全站统一的“物品名”组件：可选图标，默认链接到物品详情页（/type/:typeid）。
 * 新工具里出现物品名一律用它；没有详情页的条目（typeId 非正数）自动退化为纯文本。
 */
const props = withDefaults(
  defineProps<{
    typeId: number;
    name: string;
    /** 是否显示游戏内图标 */
    icon?: boolean;
    /** 是否链接到物品详情页 */
    link?: boolean;
    /** 在新标签页打开 */
    newTab?: boolean;
    /** 蓝图用原版还是拷贝的图标 */
    variation?: TypeVariation;
  }>(),
  { icon: true, link: true, newTab: false },
);

const showUnpublished = inject(SHOW_UNPUBLISHED, false);
const blueprintIcon = inject(BLUEPRINT_ICON, undefined);
const showIcon = computed(() => props.icon);
const linked = computed(() => props.link && Number.isInteger(props.typeId) && props.typeId > 0);

const linkAttrs = computed(() => ({
  to: { name: 'types-showinfo', params: { typeid: props.typeId } },
  ...(props.newTab ? { target: '_blank', rel: 'noopener' } : {}),
}));

const icon = computed(() => {
  try {
    return getImageUrl({ id: props.typeId, category: 'types', variation: props.variation ?? blueprintIcon?.(props.typeId) ?? 'icon', size: 64 });
  } catch {
    return '';
  }
});
</script>

<style scoped>
.type-label {
  display: inline-flex;
  align-items: center;
  gap: var(--s3);
}

.type-label-link {
  color: inherit;
  text-decoration: none;
}

.type-label-link:hover > span {
  text-decoration: underline;
}

.type-label-icon {
  width: 24px;
  height: 24px;
  flex: none;
}
</style>
