import { reactive, ref } from 'vue';
import { defineStore } from 'pinia';

export type BrowseMode = 'market' | 'category';

const MODE_KEY = 'browse-mode';

const UNPUBLISHED_KEY = 'browse-show-unpublished';

const readShowUnpublished = (): boolean => {
  try {
    return localStorage.getItem(UNPUBLISHED_KEY) === '1';
  } catch {
    return false;
  }
};

/** 上次在设置里选的列表模式；没有记录默认市场 */
const readMode = (): BrowseMode => {
  try {
    return localStorage.getItem(MODE_KEY) === 'category' ? 'category' : 'market';
  } catch {
    return 'market';
  }
};

/** 物品浏览器的左侧树状态：模式和展开的节点（只存内存，换页后保留） */
export const useBrowseStore = defineStore('BrowseStore', () => {
  const mode = ref<BrowseMode>(readMode());
  /** 用户在设置里切换：记住，下次打开恢复；路由跳到分类页临时切到分类，不记 */
  const chooseMode = (next: BrowseMode) => {
    mode.value = next;
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // 存储不可用时只在本次会话有效
    }
  };
  /** 从分类页回到市场页：恢复用户自己选的模式 */
  const restoreMode = () => {
    mode.value = readMode();
  };
  /** 左侧上方的两个标签：浏览（市场分组 / 分类合并的一棵树）和快捷栏 */
  const panel = ref<'browse' | 'quickbar'>('browse');
  const expanded = reactive(new Set<string>());
  /** 是否显示未发布的物品和属性：默认关，选择记在本机 */
  const showUnpublished = ref(readShowUnpublished());
  const chooseShowUnpublished = (next: boolean) => {
    showUnpublished.value = next;
    try {
      localStorage.setItem(UNPUBLISHED_KEY, next ? '1' : '0');
    } catch {
      // 存储不可用时只在本次会话有效
    }
  };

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

  return {
    mode,
    chooseMode,
    restoreMode,
    panel,
    expanded,
    showUnpublished,
    chooseShowUnpublished,
    toggle,
    expandAll,
    collapseAll,
  };
});
