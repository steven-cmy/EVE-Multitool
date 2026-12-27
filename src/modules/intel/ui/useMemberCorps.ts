import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { loadCorporation } from '../domain/api';
import { loadSizes } from '../domain/members';

/** 人数陆续读到时，最多隔这么久刷新一次列表 */
const FLUSH_MS = 200;

/** 联盟现在的成员军团：打开标签后才读名称和人数，换联盟或离开页面时停止 */
export function useMemberCorps(
  corporations: Ref<number[] | undefined>,
  opened: Ref<boolean>,
  resolveNames: (ids: number[]) => Promise<void>,
) {
  /** 读过的军团；值是 undefined 表示没读到 */
  const sizes = shallowRef(new Map<number, number | undefined>());
  const named = ref(false);
  let run = 0;
  let started = false;

  const load = async (ids: number[]) => {
    const mine = run;
    const active = () => mine === run;
    const found = new Map<number, number | undefined>();
    let flushed = 0;
    const flush = () => {
      flushed = Date.now();
      sizes.value = new Map(found);
    };
    void resolveNames(ids).finally(() => {
      if (active()) named.value = true;
    });
    await loadSizes(
      ids,
      async (id) => (await loadCorporation(id)).member_count,
      (id, size) => {
        found.set(id, size);
        if (Date.now() - flushed >= FLUSH_MS) flush();
      },
      active,
    );
    if (active()) flush();
  };

  watch(
    corporations,
    () => {
      run++;
      started = false;
      named.value = false;
      sizes.value = new Map();
    },
    { flush: 'sync' },
  );
  watch(
    [corporations, opened],
    ([ids, open]) => {
      if (!ids || !open || started) return;
      started = true;
      void load(ids);
    },
    { immediate: true },
  );
  onScopeDispose(() => run++);

  const total = computed(() => corporations.value?.length ?? 0);
  const read = computed(() => sizes.value.size);
  const complete = computed(() => read.value >= total.value);
  const failed = computed(
    () => [...sizes.value.values()].filter((size) => size === undefined).length,
  );
  const people = computed(() =>
    [...sizes.value.values()].reduce<number>((sum, size) => sum + (size ?? 0), 0),
  );
  return { sizes, named, total, read, complete, failed, people };
}
