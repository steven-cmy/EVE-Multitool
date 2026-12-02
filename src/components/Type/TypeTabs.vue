<script setup lang="ts">
import { defineAsyncComponent, ref, watch } from 'vue';
import { getGroup, type SdeType } from '@/api/sde';
import { TYPE_TABS, type TypeTabDef } from './tabs/registry';

/**
 * 物品详情页下半部分：概览 + 注册表里的标签页。
 * 概览走默认插槽；其它标签按注册表判断是否显示，点开才挂载（也就才请求数据）。
 */
const props = defineProps<{ type: SdeType | undefined }>();

const OVERVIEW = 'overview';
const active = ref(OVERVIEW);
const tabs = ref<TypeTabDef[]>([]);

const components = new Map<string, ReturnType<typeof defineAsyncComponent>>();
const componentOf = (tab: TypeTabDef) => {
  let component = components.get(tab.key);
  if (!component) {
    component = defineAsyncComponent(tab.component);
    components.set(tab.key, component);
  }
  return component;
};

let token = 0;
watch(
  () => props.type?.typeID,
  async () => {
    const current = ++token;
    tabs.value = [];
    active.value = OVERVIEW;
    const type = props.type;
    if (!type) {
      return;
    }
    const categoryID = await getGroup(type.groupID)
      .then((group) => group?.categoryID)
      .catch(() => undefined);
    const checks = await Promise.all(
      TYPE_TABS.map(async (tab) => {
        try {
          return (await tab.supported({ type, categoryID })) ? tab : undefined;
        } catch {
          return undefined;
        }
      }),
    );
    if (current === token) {
      tabs.value = checks.filter((tab): tab is TypeTabDef => tab !== undefined);
    }
  },
  { immediate: true },
);
</script>

<template>
  <n-tabs v-model:value="active" type="line" animated class="type-tabs" display-directive="if">
    <n-tab-pane :name="OVERVIEW" :tab="$t('types.tabs.overview')">
      <slot />
    </n-tab-pane>
    <n-tab-pane
      v-for="tab in tabs"
      :key="`${type?.typeID}-${tab.key}`"
      :name="tab.key"
      :tab="$t(tab.labelKey)"
    >
      <component :is="componentOf(tab)" v-if="type" :type="type" />
    </n-tab-pane>
  </n-tabs>
</template>

<style scoped>
.type-tabs :deep(.n-tabs-nav) {
  overflow-x: auto;
}
</style>
