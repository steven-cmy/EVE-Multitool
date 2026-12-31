import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import { minutesSeconds } from '@/modules/fitting/domain/gameFormat';
import { itemAt } from '@/modules/fitting/domain/model';
import { groupSlots } from '@/modules/fitting/domain/weaponGroups';
import {
  HEAT_RACKS,
  bestOrder,
  burnoutTimes,
  canOverheat,
  reorderRack,
  type HeatPriority,
  type HeatRack,
  type HeatSlot,
  type ModuleHeat,
} from '@/modules/fitting/domain/heatOrder';
import type { useFitBase } from '@/modules/fitting/ui/useFitBase';
import type { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import type { useFitEngine } from '@/modules/fitting/ui/useFitEngine';
import type { useFitInfo } from '@/modules/fitting/ui/useFitInfo';
import type { useFitView } from '@/modules/fitting/ui/useFitView';
import { keepOnBack } from '@/shared/back/pageMemory';

export type FitHeatDeps = {
  fit: Ref<EsfFit>;
  stats: Ref<FitStats | undefined>;
} & Pick<ReturnType<typeof useFitBase>, 'selected' | 'flash' | 'i18n'> &
  Pick<ReturnType<typeof useFitInfo>, 'counts'> &
  Pick<ReturnType<typeof useFitView>, 'caps'> &
  Pick<ReturnType<typeof useFitEngine>, 'calculateFit'> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'>;

interface HeatChoice {
  overheat: boolean;
  priority: HeatPriority;
  weight?: number;
}

/** 列表里的一项：一件装备，或一整组武器 */
export interface HeatEntry {
  key: string;
  typeID: number;
  count: number;
  canOverheat: boolean;
  overheat: boolean;
  /** 原来和优化后的槽位序号 */
  from: number[];
  to: number[];
  /** 组里最先烧毁的那件 */
  before: number;
  after: number;
}

export interface HeatRow extends HeatChoice {
  key: string;
  typeID: number;
  canOverheat: boolean;
  /** 原来和优化后的槽位序号 */
  from: number;
  to: number;
  /** 预计烧毁时间（秒）；不会受损的是 Infinity */
  before: number;
  after: number;
}

export interface HeatRackView {
  kind: HeatRack;
  rows: HeatRow[];
  /** 超载的在前（从上到下是优先级），不超载的在后 */
  entries: HeatEntry[];
  /** 排过序；没排过时超载的装备同等对待 */
  sorted: boolean;
  /** 每个位置上的装备，空槽是 undefined */
  current: (HeatRow | undefined)[];
  optimized: (HeatRow | undefined)[];
  order: number[];
  moved: boolean;
}

/** 装配页上超载装备的提示：现在的顺序比优化后早烧毁多少 */
export interface HeatLoss {
  /** 例如 `-14%` */
  text: string;
  title: string;
}

const NO_HEAT: ModuleHeat = { damage: 0, absorption: 0, cycle: 0, hp: 40 };

/** 按超载热量优化槽位顺序的窗口：打开时计算每件装备超载时的热量属性，勾选和优先级改动后立即重排 */
export function useFitHeat(deps: FitHeatDeps) {
  const { fit, stats, selected, flash, i18n, counts, caps, calculateFit, updateFit } = deps;

  const showHeat = ref(false);
  const heatError = ref<string>();
  /** 高中低槽里没离线的装备全部超载时的计算结果（超载会改变循环时间） */
  const heated = shallowRef<FitStats>();
  const choices = ref<Record<string, HeatChoice>>({});
  /** 每一排拖动后的顺序（各项第一件的槽位键）；没拖过的没有 */
  const sorting = ref<Partial<Record<HeatRack, string[]>>>({});
  /**
   * 应用过的排序（键 `舰船:槽位类型`），本次打开页面期间有效：再打开窗口时沿用，
   * 装配页的百分比也按它算，否则按自己的顺序排好后仍会显示没优化。
   * 按装备类型记，应用后装备换了槽位也对得上。
   */
  interface Remembered {
    /** 超载的装备从先到后；没排过序就没有 */
    order?: number[];
    /** 放进“不超载”区的装备 */
    cold: number[];
  }
  const remembered = ref<Record<string, Remembered>>({});
  keepOnBack('fit.heat.showHeat', showHeat);
  keepOnBack('fit.heat.choices', choices);
  keepOnBack('fit.heat.sorting', sorting);
  keepOnBack('fit.heat.remembered', remembered);
  const memoryOf = (kind: HeatRack) => remembered.value[`${fit.value.ship.type_id}:${kind}`];

  /** 排在前面的分量大一倍 */
  const weightAt = (rank: number) => 2 ** -rank;

  /** 每一项（武器组合成一项）的槽位键，第一个是这一项的键 */
  const unitsOf = (kind: HeatRack): string[][] => {
    const units: string[][] = [];
    const seen = new Set<number>();
    const indexes = fit.value.items
      .flatMap((item) => (item.slot.type === kind ? [item.slot.index] : []))
      .sort((a, b) => a - b);
    for (const index of indexes) {
      if (!seen.has(index)) {
        const members = groupSlots(fit.value, kind, index).map((slot) => slot.index);
        members.forEach((member) => seen.add(member));
        units.push(members.map((member) => `${kind}-${member}`));
      }
    }
    return units;
  };
  const typeAt = (key: string): number => {
    const [kind, index] = key.split('-');
    return itemAt(fit.value, kind as HeatRack, Number(index))!.type_id;
  };

  /** 按记住的顺序给这一排排序；同型的几件按槽位先后对应 */
  const recalled = (kind: HeatRack, chosen: Record<string, HeatChoice>): string[] | undefined => {
    const order = memoryOf(kind)?.order;
    if (!order) {
      return undefined;
    }
    const left = [...order];
    return unitsOf(kind)
      .map(([key]) => key!)
      .filter((key) => chosen[key]?.overheat)
      .map((key) => {
        const rank = left.indexOf(typeAt(key));
        if (rank >= 0) {
          left[rank] = NaN;
        }
        return { key, rank: rank < 0 ? order.length : rank };
      })
      .sort((a, b) => a.rank - b.rank)
      .map(({ key }) => key);
  };
  const recallAll = (chosen: Record<string, HeatChoice>) =>
    Object.fromEntries(
      HEAT_RACKS.flatMap((kind) => {
        const order = recalled(kind, chosen);
        return order ? [[kind, order]] : [];
      }),
    ) as Partial<Record<HeatRack, string[]>>;

  /** 先照顾超载的，其次是要启动的装备，最后是被动和离线的 */
  const tierOf = (key: string, overheat: boolean): HeatChoice => {
    const [kind, index] = key.split('-');
    const item = itemAt(fit.value, kind as HeatRack, Number(index));
    const active = item && item.state !== 'offline' && caps.value?.activatable.has(item.type_id);
    return { overheat, priority: overheat ? 'high' : active ? 'normal' : 'low' };
  };

  const defaults = (result: FitStats): Record<string, HeatChoice> => {
    const items = fit.value.items.flatMap((item) => {
      const kind = HEAT_RACKS.find((rack) => rack === item.slot.type);
      if (!kind || !('index' in item.slot)) {
        return [];
      }
      const key = `${kind}-${item.slot.index}`;
      const heatable = item.state !== 'offline' && canOverheat(result.modules?.[key]?.heat);
      return [{ item, key, kind, heatable }];
    });
    // 装配里已经标了超载的就按它，一件都没标时算上所有能超载的
    const marked = items.some(({ item, heatable }) => heatable && item.state === 'overload');
    return Object.fromEntries(
      items.map(({ item, key, kind, heatable }) => {
        const overheat =
          heatable &&
          (marked ? item.state === 'overload' : !memoryOf(kind)?.cold.includes(item.type_id));
        return [key, tierOf(key, overheat)];
      }),
    );
  };

  let token = 0;
  watch([showHeat, stats], async () => {
    const own = ++token;
    if (!showHeat.value || !stats.value) {
      heated.value = undefined;
      return;
    }
    heatError.value = undefined;
    try {
      const racks = new Set<string>(HEAT_RACKS);
      const result = await calculateFit({
        ...fit.value,
        items: fit.value.items.map((item) =>
          racks.has(item.slot.type) && item.state !== 'offline'
            ? { ...item, state: 'overload' as const }
            : item,
        ),
      });
      if (own === token) {
        choices.value = defaults(result.stats);
        sorting.value = recallAll(choices.value);
        heated.value = result.stats;
      }
    } catch (error) {
      if (own === token) {
        heatError.value = error instanceof Error ? error.message : String(error);
      }
    }
  });

  const heatLoading = computed(() => !heated.value && !heatError.value);

  const racksOf = (
    result: FitStats,
    chosen: Record<string, HeatChoice>,
    sorted: Partial<Record<HeatRack, string[]>>,
  ): HeatRackView[] => {
    const ship = result.heat;
    if (!ship) {
      return [];
    }
    const size = HEAT_RACKS.reduce((sum, kind) => sum + counts.value[kind], counts.value.rig);
    const online = fit.value.items.filter(
      (item) => HEAT_RACKS.some((kind) => kind === item.slot.type) && item.state !== 'offline',
    ).length;

    return HEAT_RACKS.flatMap((kind) => {
      const count = counts.value[kind];
      const positions = Array.from({ length: count }, (_, index) => index);
      const units = unitsOf(kind);
      const ranks = new Map(
        (sorted[kind] ?? []).flatMap((key, rank) =>
          (units.find(([first]) => first === key) ?? []).map((member) => [member, rank] as const),
        ),
      );
      const slots = positions.map((index): HeatSlot | undefined => {
        const choice = chosen[`${kind}-${index}`];
        return choice && itemAt(fit.value, kind, index)
          ? {
              ...choice,
              weight: choice.overheat ? weightAt(ranks.get(`${kind}-${index}`) ?? 0) : 1,
              heat: result.modules?.[`${kind}-${index}`]?.heat ?? NO_HEAT,
            }
          : undefined;
      });
      // 装备比槽位多时（导入的装配可能这样）不动这一排
      const overflow = fit.value.items.some(
        (item) => item.slot.type === kind && item.slot.index >= count,
      );
      // 没有能超载的装备时，顺序怎么排都一样，不列出来
      const heatable = fit.value.items.some(
        (item) =>
          item.slot.type === kind &&
          item.state !== 'offline' &&
          canOverheat(slots[item.slot.index]?.heat),
      );
      if (overflow || !heatable) {
        return [];
      }
      const attenuation = ship.attenuation[kind];
      const order = bestOrder(slots, attenuation);
      const times = (arranged: (HeatSlot | undefined)[]) =>
        burnoutTimes(arranged, attenuation, ship.generation, size > 0 ? online / size : 0);
      const before = times(slots);
      const after = times(order.map((from) => slots[from]));
      const current = slots.map((slot, from): HeatRow | undefined => {
        if (!slot) {
          return undefined;
        }
        const item = itemAt(fit.value, kind, from)!;
        const to = order.indexOf(from);
        return {
          key: `${kind}-${from}`,
          typeID: item.type_id,
          canOverheat: item.state !== 'offline' && canOverheat(slot.heat),
          overheat: slot.overheat,
          priority: slot.priority,
          from,
          to,
          before: before[from]!,
          after: after[to]!,
        };
      });
      const rows = current.filter((row) => row !== undefined);
      const entries = units
        .map((keys): HeatEntry => {
          const members = rows.filter((row) => keys.includes(row.key));
          const [first] = members;
          return {
            key: keys[0]!,
            typeID: first!.typeID,
            count: members.length,
            canOverheat: members.some((row) => row.canOverheat),
            overheat: members.some((row) => row.overheat),
            from: members.map((row) => row.from),
            to: members.map((row) => row.to).sort((a, b) => a - b),
            before: Math.min(...members.map((row) => row.before)),
            after: Math.min(...members.map((row) => row.after)),
          };
        })
        .sort(
          (a, b) =>
            Number(b.overheat) - Number(a.overheat) ||
            (ranks.get(a.key) ?? 0) - (ranks.get(b.key) ?? 0) ||
            a.from[0]! - b.from[0]!,
        );
      return [
        {
          kind,
          rows,
          entries,
          sorted: sorted[kind] !== undefined,
          current,
          optimized: order.map((from) => current[from]),
          order,
          moved: order.some((from, to) => from !== to),
        },
      ];
    });
  };

  const heatRacks = computed(() =>
    heated.value ? racksOf(heated.value, choices.value, sorting.value) : [],
  );

  /**
   * 标为超载的装备现在的预计烧毁时间比优化后短百分之几，键 `槽位-序号`。
   * 已经最好、或优化后反而更短（让位给别的装备）的不列。
   */
  const heatLoss = shallowRef<Record<string, HeatLoss>>({});
  watch(
    // 最后一项让切换语言后提示文字跟着变
    [stats, caps, remembered, () => i18n.t('fitting.heat.title')],
    () => {
      const result = stats.value;
      const marked = fit.value.items.some(
        (item) =>
          item.state === 'overload' &&
          'index' in item.slot &&
          canOverheat(result?.modules?.[`${item.slot.type}-${item.slot.index}`]?.heat),
      );
      if (!result || !marked) {
        heatLoss.value = {};
        return;
      }
      const chosen = defaults(result);
      heatLoss.value = Object.fromEntries(
        racksOf(result, chosen, recallAll(chosen)).flatMap((rack) =>
          rack.rows.flatMap((row) => {
            const percent = Math.round((1 - row.before / row.after) * 100);
            return row.overheat && percent >= 1
              ? [
                  [
                    row.key,
                    {
                      text: `-${percent}%`,
                      title: i18n.t('fitting.heat.loss', {
                        percent,
                        current: minutesSeconds(row.before),
                        optimized: minutesSeconds(row.after),
                      }),
                    },
                  ],
                ]
              : [];
          }),
        ),
      );
    },
    { immediate: true },
  );

  /** 把一项放到超载列表的第 `at` 位，或放进不超载区（`at` 为空） */
  const placeHeat = (kind: HeatRack, key: string, at?: number) => {
    const rack = heatRacks.value.find((entry) => entry.kind === kind);
    const unit = unitsOf(kind).find(([first]) => first === key);
    if (!rack || !unit || !rack.entries.find((entry) => entry.key === key)?.canOverheat) {
      return;
    }
    const hot = rack.entries.filter((entry) => entry.overheat).map((entry) => entry.key);
    const rest = hot.filter((other) => other !== key);
    if (at !== undefined) {
      rest.splice(at, 0, key);
      sorting.value = { ...sorting.value, [kind]: rest };
    } else if (sorting.value[kind]) {
      sorting.value = { ...sorting.value, [kind]: rest };
    }
    choices.value = {
      ...choices.value,
      ...Object.fromEntries(
        unit.map((member) => [
          member,
          { ...choices.value[member]!, ...tierOf(member, at !== undefined) },
        ]),
      ),
    };
  };

  /** 清掉这一排的排序：超载的装备重新同等对待 */
  const resetHeat = (kind: HeatRack) => {
    sorting.value = { ...sorting.value, [kind]: undefined };
  };

  const rememberSorting = () => {
    const next = { ...remembered.value };
    for (const rack of heatRacks.value) {
      const hot = rack.entries.filter((entry) => entry.overheat).map((entry) => entry.typeID);
      next[`${fit.value.ship.type_id}:${rack.kind}`] = {
        order: rack.sorted ? hot : undefined,
        cold: rack.entries
          .filter((entry) => entry.canOverheat && !entry.overheat && !hot.includes(entry.typeID))
          .map((entry) => entry.typeID),
      };
    }
    remembered.value = next;
  };

  const applyHeatOrder = () => {
    const moves = heatRacks.value.filter((rack) => rack.moved);
    rememberSorting();
    showHeat.value = false;
    if (moves.length === 0) {
      return;
    }
    updateFit(
      (current) => moves.reduce((next, rack) => reorderRack(next, rack.kind, rack.order), current),
      'heat order',
    );
    // 选中的是槽位，装备换了位置后不再对应
    selected.value = [];
    flash(i18n.t('fitting.heat.applied'));
  };

  return {
    showHeat,
    heatRacks,
    heatError,
    heatLoading,
    heatLoss,
    placeHeat,
    resetHeat,
    applyHeatOrder,
  };
}
