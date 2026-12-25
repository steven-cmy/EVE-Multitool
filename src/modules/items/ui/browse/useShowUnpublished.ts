import { computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useBrowseStore } from '@/modules/items/store/BrowseStore';

/**
 * 分类页和物品组页的“显示未发布”：和左侧设置里是同一个开关，另外认地址里的 `unpublished=1`
 * （分享的链接）。链接只对打开的这一页有效，不改本机记住的选择。
 */
export function useShowUnpublished() {
  const store = useBrowseStore();
  const route = useRoute();
  const router = useRouter();

  const syncQuery = (value: boolean) => {
    if ((route.query.unpublished === '1') === value) return;
    const query = { ...route.query };
    if (value) {
      query.unpublished = '1';
    } else {
      delete query.unpublished;
    }
    void router.replace({ query });
  };
  watch(() => store.showUnpublished, syncQuery);

  return computed({
    get: () => store.showUnpublished || route.query.unpublished === '1',
    set: (value) => {
      store.chooseShowUnpublished(value);
      syncQuery(value);
    },
  });
}
