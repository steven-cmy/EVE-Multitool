import { ref } from 'vue';
import { defineStore } from 'pinia';
import { db } from '@/core/db/db';
import { STOCKPILE_ID } from '@/modules/industry/domain/plan/plans';
import { deposit, parsePile, setPileItem, withdraw, type PileItem } from '@/modules/industry/domain/plan/stockpile';

/** 囤货：所有计划共用，存在本机 `Plans` 表单独的一行。每次改动都从存着的那份改起，两个标签页不会互相盖掉 */
export const useStockpileStore = defineStore('StockpileStore', () => {
  const items = ref<PileItem[]>([]);
  const ready = ref(false);
  const failed = ref(false);

  async function load() {
    try {
      items.value = parsePile((await db.Plans.get(STOCKPILE_ID))?.data);
      failed.value = false;
    } catch {
      failed.value = true;
    }
    ready.value = true;
  }

  async function change(edit: (pile: PileItem[]) => PileItem[]): Promise<boolean> {
    try {
      items.value = await db.transaction('rw', db.Plans, async () => {
        const next = edit(parsePile((await db.Plans.get(STOCKPILE_ID))?.data));
        await db.Plans.put({ id: STOCKPILE_ID, data: JSON.parse(JSON.stringify(next)) });
        return next;
      });
      failed.value = false;
    } catch {
      failed.value = true;
    }
    return !failed.value;
  }

  // 别的标签页可能改过
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && ready.value) void load();
    });
  }

  return {
    items,
    ready,
    failed,
    load,
    put: (added: readonly PileItem[]) => change((pile) => deposit(pile, added)),
    take: (wanted: readonly PileItem[]) => change((pile) => withdraw(pile, wanted)),
    set: (item: PileItem) => change((pile) => setPileItem(pile, item)),
  };
});
