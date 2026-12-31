import { computed, ref, shallowRef, watch } from 'vue';
import { DEFAULT_HUB_KEY, getTradeHub } from '@/core/capabilities/prices/hubs';
import { jumpsFrom, type GateGraph } from '@/core/sde/gateRoute';
import { loadGateGraph } from '@/core/sde/gates';
import { useTokenStore } from '@/core/sso/TokenStore';
import { characterSystemId } from '@/shared/market/defaultLocation';

/** 从哪个星系算跳数：选过的优先，其次角色所在的星系，都没有时用吉他 */
export function useOrigin(chosen: () => number | undefined) {
  const tokens = useTokenStore();
  const jita = getTradeHub(DEFAULT_HUB_KEY)!.systemId;
  const home = ref(jita);
  const locating = ref(false);
  let latest = 0;
  watch(
    () => tokens.activeCharacter?.id,
    async () => {
      const mine = ++latest;
      locating.value = true;
      const here = await characterSystemId();
      if (mine !== latest) return;
      home.value = here ?? jita;
      locating.value = false;
    },
    { immediate: true },
  );

  const graph = shallowRef<GateGraph>();
  const graphError = ref<string>();
  const loadGraph = async () => {
    graphError.value = undefined;
    try {
      graph.value = await loadGateGraph();
    } catch (error) {
      graphError.value = (error as Error).message;
    }
  };
  void loadGraph();

  const origin = computed(() => chosen() ?? home.value);
  const jumps = computed(() => graph.value && jumpsFrom(graph.value, origin.value));
  /** 还不知道从哪里算，跳数马上会变 */
  const busy = computed(() => locating.value && !chosen());
  return { origin, jumps, busy, graphError, loadGraph };
}
