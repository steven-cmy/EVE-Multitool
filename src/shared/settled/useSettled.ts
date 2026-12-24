import { onScopeDispose, ReactiveEffect, reactive, ref, shallowRef, type Ref, type ShallowRef } from 'vue';

/** 连着算多久就让一次页面；上次一共不到多久的，直接算完，不用等转圈画出来 */
const [SLICE_MS, QUICK_MS] = [12, 30];
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
/** 等页面把刚改的输入和转圈画出来；页面在后台时不会画，最多等一小会 */
const painted = () =>
  new Promise<void>((resolve) => {
    const late = setTimeout(resolve, 60);
    if (typeof requestAnimationFrame !== 'function') return;
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(late);
        resolve();
      }, 0),
    );
  });

type Sources = Record<string, Readonly<Ref<unknown>>>;
type Settled<T extends Sources> = { [K in keyof T]: Readonly<ShallowRef<T[K]['value']>> };
/** 第一次算完之前看到的；本来就可能没有值的不用给 */
type Initial<T extends Sources> = { [K in keyof T as undefined extends T[K]['value'] ? never : K]: T[K]['value'] };

/**
 * 算起来费时间的结果，分段算完再一起换给页面看：
 *  - 任何一项的来源一变就重新算，中间又变了就丢掉重来，所以连着改只算最后一次，旧结果也不会盖住新的；
 *  - 没算完时页面看到的还是上一次的整套结果，各项之间不会一新一旧；
 *  - lazy 里的只在有人要用（need）时才算；
 *  - hold 返回 true 时先不换，页面接着看上一次的，也还算在忙；等它变回 false 再算。给的是上一次换出去的那一套。
 */
export function useSettled<T extends Sources>(
  live: T,
  options: { initial: Initial<T>; /** 中间结果，单独占一段 */ steps?: readonly Readonly<Ref<unknown>>[]; lazy?: readonly (keyof T & string)[]; hold?: (last: Partial<{ [K in keyof T]: T[K]['value'] }>) => boolean },
) {
  const { steps = [], lazy = [], hold } = options;
  const initial = options.initial as Record<string, unknown>;
  const names = Object.keys(live) as (keyof T & string)[];
  const shown = Object.fromEntries(names.map((name) => [name, shallowRef(initial[name])])) as Record<string, ShallowRef<unknown>>;
  const wanted = reactive(new Map<string, number>());
  const busy = ref(true);
  const active = () => names.filter((name) => !lazy.includes(name) || (wanted.get(name) ?? 0) > 0);

  let last: Partial<{ [K in keyof T]: T[K]['value'] }> = {};
  let turn = 0;
  let cost = Number.POSITIVE_INFINITY;
  const settle = async (mine: number) => {
    await (cost < QUICK_MS ? Promise.resolve() : painted());
    if (mine !== turn) return;
    // 要等的时候不白算；effect 记住在等什么，变了会再来
    if (hold?.(last)) return void effect.run();
    let since = performance.now();
    let spent = 0;
    // 一项一项先算好；computed 会记住结果，最后一起取时不用再算
    for (const source of [...steps, ...active().map((name) => live[name]!)]) {
      if (mine !== turn) return;
      void source.value;
      const now = performance.now();
      if (now - since < SLICE_MS) continue;
      spent += now - since;
      await pause();
      since = performance.now();
    }
    if (mine !== turn) return;
    const next = effect.run();
    if (!next) return;
    cost = spent + performance.now() - since;
    for (const [name, value] of next) shown[name]!.value = value;
    last = Object.fromEntries(next) as typeof last;
    busy.value = false;
  };
  const restart = () => {
    turn += 1;
    busy.value = true;
    settle(turn).catch((error: unknown) => {
      busy.value = false;
      // 出错的也要记住用了什么，来源变了才会再算
      try {
        effect.run();
      } catch {
        // 同一个错，下面报
      }
      // 交给页面统一的出错处理，不悄悄吞掉
      queueMicrotask(() => {
        throw error;
      });
    });
  };
  const effect = new ReactiveEffect(() => (hold?.(last) ? undefined : active().map((name) => [name, live[name]!.value] as const)));
  effect.scheduler = restart;
  restart();
  onScopeDispose(() => {
    turn += 1;
    effect.stop();
  });

  /** 用到 lazy 里的某一项；组件卸载时自动不再算 */
  const need = (name: keyof T & string) => {
    wanted.set(name, (wanted.get(name) ?? 0) + 1);
    onScopeDispose(() => {
      wanted.set(name, wanted.get(name)! - 1);
      if (!wanted.get(name)) shown[name]!.value = initial[name];
    });
  };
  return { shown: shown as unknown as Settled<T>, busy: busy as Readonly<Ref<boolean>>, need };
}
