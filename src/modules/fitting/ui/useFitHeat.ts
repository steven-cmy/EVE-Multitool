import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import { minutesSeconds } from '@/modules/fitting/domain/gameFormat';
import { itemAt } from '@/modules/fitting/domain/model';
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
  /**
   * 应用过的优先级（键 `舰船:装备`），本次打开页面期间有效：再打开窗口时沿用，
   * 装配页的百分比也按它算，否则按自己的优先级排好后仍会显示没优化。
   */
  const remembered = ref<Record<string, HeatPriority>>({});
  const memoryKey = (typeID: number) => `${fit.value.ship.type_id}:${typeID}`;

  const defaults = (result: FitStats): Record<string, HeatChoice> => {
    const items = fit.value.items.flatMap((item) => {
      const kind = HEAT_RACKS.find((rack) => rack === item.slot.type);
      if (!kind || !('index' in item.slot)) {
        return [];
      }
      const key = `${kind}-${item.slot.index}`;
      const heatable = item.state !== 'offline' && canOverheat(result.modules?.[key]?.heat);
      return [{ item, key, heatable }];
    });
    // 装配里已经标了超载的就按它，一件都没标时算上所有能超载的
    const marked = items.some(({ item, heatable }) => heatable && item.state === 'overload');
    return Object.fromEntries(
      items.map(({ item, key, heatable }) => {
        const overheat = heatable && (!marked || item.state === 'overload');
        const active = item.state !== 'offline' && caps.value?.activatable.has(item.type_id);
        const priority: HeatPriority = overheat ? 'high' : active ? 'normal' : 'low';
        return [key, { overheat, priority: remembered.value[memoryKey(item.type_id)] ?? priority }];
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
        heated.value = result.stats;
      }
    } catch (error) {
      if (own === token) {
        heatError.value = error instanceof Error ? error.message : String(error);
      }
    }
  });

  const heatLoading = computed(() => !heated.value && !heatError.value);

  const racksOf = (result: FitStats, chosen: Record<string, HeatChoice>): HeatRackView[] => {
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
      const slots = positions.map((index): HeatSlot | undefined => {
        const choice = chosen[`${kind}-${index}`];
        return choice && itemAt(fit.value, kind, index)
          ? { ...choice, heat: result.modules?.[`${kind}-${index}`]?.heat ?? NO_HEAT }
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
      return [
        {
          kind,
          rows: current.filter((row) => row !== undefined),
          current,
          optimized: order.map((from) => current[from]),
          order,
          moved: order.some((from, to) => from !== to),
        },
      ];
    });
  };

  const heatRacks = computed(() => (heated.value ? racksOf(heated.value, choices.value) : []));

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
      heatLoss.value = Object.fromEntries(
        racksOf(result, defaults(result)).flatMap((rack) =>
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

  const setHeatChoice = (key: string, change: Partial<HeatChoice>) => {
    const choice = choices.value[key];
    if (choice) {
      choices.value = { ...choices.value, [key]: { ...choice, ...change } };
    }
  };

  /** 记下和默认不同的优先级；同型装备选得不一样时没法按型号记，保持默认 */
  const rememberPriorities = () => {
    const result = heated.value;
    if (!result) {
      return;
    }
    const next = { ...remembered.value };
    const rows = heatRacks.value.flatMap((rack) => rack.rows);
    for (const { typeID } of rows) {
      delete next[memoryKey(typeID)];
    }
    remembered.value = next;
    const usual = defaults(result);
    const changed = new Set(
      rows.filter((row) => usual[row.key]?.priority !== row.priority).map((row) => row.typeID),
    );
    for (const typeID of changed) {
      const priorities = new Set(
        rows.filter((row) => row.typeID === typeID).map((row) => row.priority),
      );
      if (priorities.size === 1) {
        next[memoryKey(typeID)] = [...priorities][0]!;
      }
    }
    remembered.value = { ...next };
  };

  const applyHeatOrder = () => {
    const moves = heatRacks.value.filter((rack) => rack.moved);
    rememberPriorities();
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

  return { showHeat, heatRacks, heatError, heatLoading, heatLoss, setHeatChoice, applyHeatOrder };
}
