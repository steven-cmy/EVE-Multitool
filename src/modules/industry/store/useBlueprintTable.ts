import { ref } from 'vue';
import { getBlueprintTable } from '@/core/sde/industry';
import type { BlueprintActivity, SdeBlueprint } from '@/core/sde/types';

let table: Promise<Map<number, SdeBlueprint>> | undefined;

/** 蓝图整表（gzip 约 180KB，客户端已做内存去重）按 id 索引，所有图纸类工具共用 */
export const loadBlueprintMap = (): Promise<Map<number, SdeBlueprint>> => {
  table ??= getBlueprintTable()
    .then((rows) => new Map(rows.map((row) => [row.blueprintTypeID, row])))
    .catch((error) => {
      table = undefined;
      throw error;
    });
  return table;
};

/** 哪些蓝图有给定活动（选择器与“我的蓝图”过滤用） */
export function useBlueprintTable() {
  const map = ref<Map<number, SdeBlueprint>>(new Map());
  const error = ref<string>();
  const load = async () => {
    try {
      map.value = await loadBlueprintMap();
      error.value = undefined;
    } catch (e) {
      error.value = (e as Error).message;
    }
  };
  void load();
  const has = (blueprintTypeID: number, activity: BlueprintActivity): boolean =>
    !!map.value.get(blueprintTypeID)?.activities[activity];
  return { map, error, has, reload: load };
}
