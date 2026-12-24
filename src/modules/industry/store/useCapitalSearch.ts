import { onScopeDispose, ref, shallowRef, watch } from 'vue';
import { searchCapital, type SearchInput, type SearchResult } from '@/modules/industry/domain/plan/capitalSearch';

/** 改动停下多久再开始算；每次最多连着算多久，中间让页面有空响应 */
const [SETTLE_MS, SLICE_MS] = [250, 24];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 在后台一点点挑资金上最好的方案；计划一变就从头再来。source 没有值时不算 */
export function useCapitalSearch<T>(source: () => SearchInput<T> | undefined) {
  const result = shallowRef<SearchResult<T>>();
  const searching = ref(false);
  const tried = ref(0);
  let turn = 0;
  const search = async (input: SearchInput<T>, mine: number) => {
    await sleep(SETTLE_MS);
    const attempts = searchCapital(input);
    while (mine === turn) {
      const until = performance.now() + SLICE_MS;
      let next = attempts.next();
      while (!next.done && performance.now() < until) next = attempts.next();
      if (next.done) {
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
  return { result, searching, tried };
}
