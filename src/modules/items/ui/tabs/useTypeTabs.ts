import { defineAsyncComponent, ref, watch, type Ref } from 'vue';
import { getGroup, type SdeType } from '@/core/sde';
import { getTypeTabs, type TypeTabDef } from '@/core/modules/typeTabs';
import { useBrowseStore } from '@/modules/items/store/BrowseStore';

/**
 * 计算当前物品要显示哪些注册表标签，并给出每个标签的异步组件。
 * 标签本身由 TypeAttributes 的 `extra` 插槽和概览、属性、市场等标签并列渲染；
 * 组件只在标签被点开时才挂载（n-tabs 默认 display-directive="if"），所以不会产生多余请求。
 */
export function useTypeTabs(type: Ref<SdeType | undefined>) {
  const tabs = ref<TypeTabDef[]>([]);
  const browse = useBrowseStore();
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
    [() => type.value?.typeID, () => browse.showUnpublished] as const,
    async ([typeID, showUnpublished], [previousID]) => {
      const current = ++token;
      // 只切换“显示未发布”时保留现有标签，重新判断完再换
      const sameType = typeID !== undefined && typeID === previousID;
      if (!sameType) tabs.value = [];
      const entry = type.value;
      if (!entry) {
        return;
      }
      const categoryID = await getGroup(entry.groupID)
        .then((group) => group?.categoryID)
        .catch(() => undefined);
      // 哪个标签先判断完就先显示，要等网络的标签不拖住其他的
      const defs = getTypeTabs();
      const shown = new Set<string>();
      await Promise.all(
        defs.map(async (tab) => {
          try {
            if (!(await tab.supported({ type: entry, categoryID, showUnpublished }))) return;
          } catch {
            return;
          }
          if (current !== token) return;
          shown.add(tab.key);
          if (!sameType) tabs.value = defs.filter((def) => shown.has(def.key));
        }),
      );
      if (sameType && current === token) tabs.value = defs.filter((def) => shown.has(def.key));
    },
    { immediate: true },
  );

  return { tabs, componentOf };
}
