import { onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { IntelError, loadRoster, type CorpRoster } from '../domain/api';
import { appendMembers } from '../domain/roster';

/** 军团现在的成员（EveWho）：打开标签后读第一页，之后由列表滚动到底时再要下一页 */
export function useCorpRoster(corporation: Ref<number | undefined>, opened: Ref<boolean>) {
  const members = shallowRef<CorpRoster['members']>([]);
  /** 最近读到的一页；还没读到时没有 */
  const last = shallowRef<CorpRoster>();
  const loading = ref(false);
  const failed = ref(false);
  /** EveWho 没有收录这个军团（例如 NPC 军团） */
  const missing = ref(false);
  let run = 0;

  const loadNext = async () => {
    const id = corporation.value;
    const page = (last.value?.page ?? 0) + 1;
    if (!id || loading.value || missing.value || (last.value && page > last.value.pages)) return;
    const mine = run;
    loading.value = true;
    failed.value = false;
    try {
      const found = await loadRoster(id, page);
      if (mine !== run) return;
      members.value = appendMembers(members.value, found.members);
      last.value = found;
    } catch (error) {
      if (mine !== run) return;
      if (error instanceof IntelError && error.kind === 'notFound') missing.value = true;
      else failed.value = true;
    }
    loading.value = false;
  };

  watch(
    corporation,
    () => {
      run++;
      members.value = [];
      last.value = undefined;
      loading.value = false;
      failed.value = false;
      missing.value = false;
    },
    { flush: 'sync' },
  );
  watch(
    [corporation, opened],
    ([, open]) => {
      if (open && !last.value) void loadNext();
    },
    { immediate: true },
  );
  onScopeDispose(() => run++);

  return { members, last, loading, failed, missing, loadNext };
}
