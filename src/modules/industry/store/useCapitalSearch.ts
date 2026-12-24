import { onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { searchCapital, type SearchInput, type SearchResult } from '@/modules/industry/domain/plan/capitalSearch';

/** 改动停下多久再开始算；每次最多连着算多久，中间让页面有空响应 */
const [SETTLE_MS, SLICE_MS] = [250, 24];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 在后台一点点挑资金上最好的方案 */
export const useCapitalSearch = <T>(source: Readonly<Ref<SearchInput<T> | undefined>>) => useSearch<SearchInput<T>, SearchResult<T> | undefined>(source, searchCapital);

/** 要试很多次的，在后台一点点试；条件一变就从头再来。source 没有值时不算 */
export function useSearch<I extends object, R>(source: Readonly<Ref<I | undefined>>, run: (input: I) => Generator<number, R>) {
  const result = shallowRef<R>();
  /** 结果是按哪一份条件找的；条件已经变了就不能用 */
  const found = shallowRef<I>();
  const searching = ref(false);
  const tried = ref(0);
  let turn = 0;
  const search = async (input: I, mine: number) => {
    await sleep(SETTLE_MS);
    const attempts = run(input);
    while (mine === turn) {
      const until = performance.now() + SLICE_MS;
      let next = attempts.next();
      while (!next.done && performance.now() < until) next = attempts.next();
      if (next.done) {
        found.value = input;
        result.value = next.value;
        searching.value = false;
        return;
      }
      tried.value = next.value;
      await sleep(0);
    }
  };
  watch(
    source,
    (input) => {
      turn += 1;
      result.value = undefined;
      tried.value = 0;
      searching.value = !!input;
      if (input) void search(input, turn);
    },
    { immediate: true },
  );
  onScopeDispose(() => (turn += 1));
  return { result, found, searching, tried };
}
