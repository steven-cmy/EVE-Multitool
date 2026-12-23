import { onScopeDispose, ref, watch, type Ref } from 'vue';
import {
  clickModule,
  cycleLeft,
  isRunning,
  openingStates,
  retarget,
  type ModuleState,
  type ShipModule,
} from '@/modules/overview/domain/combat';

/** 自己船上装备的运行状态：点击、跑完一轮后停下、目标变化。换场景时重新开场 */
export function useModules(
  scene: Ref<string>,
  modules: Ref<readonly ShipModule[]>,
  locked: Ref<readonly string[]>,
  active: Ref<string | undefined>,
) {
  const states = ref<ModuleState[]>(openingStates(modules.value, locked.value, Date.now()));
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  const clear = (index: number) => {
    clearTimeout(timers.get(index));
    timers.delete(index);
  };
  const clearAll = () => [...timers.keys()].forEach(clear);

  function click(index: number) {
    const module = modules.value[index]!;
    const before = states.value[index]!;
    const now = Date.now();
    const after = clickModule(module, before, active.value, now);
    states.value[index] = after;
    if (after.status !== 'stopping' || before.status === 'stopping') return;
    timers.set(
      index,
      setTimeout(
        () => {
          timers.delete(index);
          states.value[index] = { status: 'idle' };
        },
        cycleLeft(module, after.since, now),
      ),
    );
  }

  watch([scene, locked, active], ([nextScene], [lastScene]) => {
    if (nextScene !== lastScene) {
      clearAll();
      states.value = openingStates(modules.value, locked.value, Date.now());
      return;
    }
    states.value = states.value.map((state, index) => {
      const next = retarget(modules.value[index]!, state, locked.value, active.value, Date.now());
      if (!isRunning(next)) clear(index);
      return next;
    });
  });
  onScopeDispose(clearAll);

  return { states, click };
}
