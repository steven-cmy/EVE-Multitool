import { reactive, ref } from 'vue';
import { defineStore } from 'pinia';

export type BrowseMode = 'market' | 'category';

/** 物品浏览器的左侧树状态：模式和展开的节点（只存内存，换页后保留） */
export const useBrowseStore = defineStore('BrowseStore', () => {
  const mode = ref<BrowseMode>('market');
  /** 左侧上方的两个标签：浏览（市场分组 / 分类合并的一棵树）和快捷栏 */
  const panel = ref<'browse' | 'quickbar'>('browse');
  const expanded = reactive(new Set<string>());
  const showUnpublished = ref(false);

  const toggle = (key: string) => {
    if (expanded.has(key)) {
      expanded.delete(key);
    } else {
      expanded.add(key);
    }
  };

  const expandAll = (keys: string[]) => {
    for (const key of keys) {
      expanded.add(key);
    }
  };

  const collapseAll = () => expanded.clear();

  return { mode, panel, expanded, showUnpublished, toggle, expandAll, collapseAll };
});
