import { ref } from 'vue';
import type { DataTableSortState } from 'naive-ui';

type Order = 'ascend' | 'descend';

/**
 * 表格点表头排序。自己排，不用 naive-ui 的：没有值的行（到不了、不判断）升序降序都要在最后。
 * 点到第三下回到默认的顺序。
 */
export function useTableSort(key: string, order: Order) {
  const sort = ref<{ key: string; order: Order }>({ key, order });
  const onSort = (state: DataTableSortState | DataTableSortState[] | null) => {
    const next = Array.isArray(state) ? state[0] : state;
    const { value } = sort;
    if (next && next.order) sort.value = { key: String(next.columnKey), order: next.order };
    // 默认就是从高到低的列，下一次点击 naive-ui 给的是“不排”，这时改成从低到高
    else if (value.key === key && value.order === order) {
      sort.value = { key, order: order === 'ascend' ? 'descend' : 'ascend' };
    } else sort.value = { key, order };
  };
  /** 写进可以排序的列 */
  const sortable = (column: string) => ({
    sorter: true as const,
    sortOrder: sort.value.key === column ? sort.value.order : (false as const),
  });
  return { sort, onSort, sortable };
}
