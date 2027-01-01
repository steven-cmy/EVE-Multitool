import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  type CheckedFit,
  type FitCheck,
  type FitCheckResult,
  loadFitCheck,
} from '@/modules/fitting';
import { type Four, type Report, report, sharesOf, stageOf } from '../domain/check';
import { climb, type Mode, type Place, type Stack, stacksOf } from '../domain/stacks';
import type { RatData } from './useRatText';

const STORAGE_KEY = 'dungeon-check-fit';
/** 记在本机的：已保存装配的编号，或者粘贴的那一套 */
type Remembered = { savedID: string } | CheckedFit;
function remembered(): Remembered | undefined {
  try {
    return (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Remembered) ?? undefined;
  } catch {
    return undefined;
  }
}
function remember(one: CheckedFit) {
  try {
    const { savedID } = one;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(savedID ? { savedID } : one));
  } catch {
    // 存不下时只是下次要重新选
  }
}

export interface Row {
  stack: Stack;
  report: Report;
}
export interface Results {
  place: Place;
  rows: Row[];
  /** 最多能一起扛几波：叠到第几波为止都不是红的；一波都扛不住时是空的，只有一波时没有 */
  most?: { upTo?: number; all: boolean };
  /** 没有怪毁电时的电容 */
  calm: Report['capacitor'];
}

/** 选装配、按波次反复算。引擎和装配数据在这里才加载 */
export function useCheck(
  query: () =>
    { data: RatData; place: Place; mode: Mode; picked: Stack; delay: number } | undefined,
) {
  const { t } = useI18n();
  type Tool = Awaited<ReturnType<Awaited<ReturnType<typeof loadFitCheck>>['openFitCheck']>>;
  type Ready = Awaited<ReturnType<typeof loadFitCheck>>;
  const loaded = shallowRef<{ module: Ready; tool: Tool }>();
  const failed = ref<string>();
  const saved = shallowRef<CheckedFit[]>([]);
  const chosen = shallowRef<CheckedFit>();
  const prepared = shallowRef<FitCheck>();
  const results = shallowRef<Results>();
  /** 打出去的四种伤害各占几成 */
  const mix = shallowRef<Four>();
  const busy = ref(false);
  const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
  let gone = false;
  onScopeDispose(() => (gone = true));

  const start = async () => {
    failed.value = undefined;
    try {
      const module = await loadFitCheck();
      const tool = await module.openFitCheck(t);
      if (gone) return;
      loaded.value = { module, tool };
      saved.value = tool.saved();
      const last = remembered();
      if (!last) return;
      chosen.value =
        'fit' in last ? last : saved.value.find(({ savedID }) => savedID === last.savedID);
    } catch (error) {
      failed.value = reason(error);
    }
  };
  void start();

  const choose = (one: CheckedFit) => {
    chosen.value = one;
    remember(one);
  };
  /** 读粘贴的文字，读不出时抛出原因；返回认不出、已跳过的物品 */
  const paste = async (text: string): Promise<string[]> => {
    const { skipped, ...one } = await loaded.value!.tool.read(text);
    choose(one);
    return skipped;
  };

  /** 只有伤害占比和毁电会改变装配的结果，一样的不重算 */
  let known = new Map<string, Promise<FitCheckResult>>();
  const EVEN: Four = [0.25, 0.25, 0.25, 0.25];
  const run = (fit: FitCheck, shares: Four = EVEN, neuts: Parameters<FitCheck['run']>[1] = []) => {
    const key = JSON.stringify([shares, neuts]);
    let pending = known.get(key);
    if (!pending) {
      pending = fit.run(shares, neuts);
      pending.catch(() => known.delete(key));
      known.set(key, pending);
    }
    return pending;
  };

  let ticket = 0;
  const compute = async () => {
    const mine = ++ticket;
    const { value: fit } = prepared;
    const asked = query();
    if (!fit || !asked) {
      results.value = undefined;
      busy.value = false;
      return;
    }
    const { data, place, mode, picked, delay } = asked;
    busy.value = true;
    failed.value = undefined;
    try {
      const rowOf = async (stack: Stack): Promise<Row | undefined> => {
        const stage = stageOf(place, stack, data.rooms);
        const result = await run(fit, sharesOf(stage.all.dps), stage.all.neuts);
        // 换了条件，后面的不用再算
        return mine === ticket ? { stack, report: report(stage, result, fit, delay) } : undefined;
      };
      const rows: Row[] = [];
      for (const stack of stacksOf(place, mode, picked)) {
        const row = await rowOf(stack);
        if (!row) return;
        rows.push(row);
      }
      const steps = climb(place);
      let most: Results['most'] = steps.length ? { all: true } : undefined;
      for (const stack of steps) {
        const row = await rowOf(stack);
        if (!row) return;
        if (row.report.verdict === 'fail') {
          most = { ...most, all: false };
          break;
        }
        most = { all: true, upTo: stack[stack.length - 1] as number };
      }
      const { stats } = await run(fit);
      if (mine !== ticket) return;
      const { depletesIn, stable } = stats.capacitor;
      results.value = {
        place,
        rows,
        most,
        calm: { stable: depletesIn < 0, percent: stable, seconds: depletesIn },
      };
    } catch (error) {
      if (mine !== ticket) return;
      results.value = undefined;
      failed.value = reason(error);
    }
    busy.value = false;
  };
  watch(chosen, async (one) => {
    const tool = loaded.value?.tool;
    if (!one || !tool) return;
    ticket++;
    busy.value = true;
    try {
      const fit = await tool.prepare(one);
      if (gone || chosen.value !== one) return;
      known = new Map();
      prepared.value = fit;
      const shares = await fit.mix().catch(() => undefined);
      if (!gone && chosen.value === one) mix.value = shares && [...shares];
    } catch (error) {
      if (chosen.value !== one) return;
      busy.value = false;
      failed.value = reason(error);
    }
  });
  watch([prepared, query], () => void compute());
  onScopeDispose(() => ticket++);

  return {
    ready: computed(() => !!loaded.value),
    skills: computed(() => loaded.value?.tool.skills()),
    send: (profile: Parameters<Ready['applySiteProfile']>[0]) =>
      loaded.value!.module.applySiteProfile(profile),
    busy,
    choose,
    chosen,
    failed,
    mix,
    paste,
    prepared,
    results,
    saved,
    start,
  };
}
