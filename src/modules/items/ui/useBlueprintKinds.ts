import { computed, ref, shallowRef, watch, type ComputedRef, type InjectionKey, type Ref } from 'vue';
import { getContractPrices, contractKey } from '@/core/backend/contracts';
import { hasLpOffers } from '@/core/backend/loyalty';
import { loadVariationIndex } from '@/core/sde';
import {
  blueprintKinds,
  originalOnly,
  shownKind,
  type BlueprintKind,
  type BlueprintKinds,
} from '@/modules/items/domain/blueprintKinds';

/** 详情页当前看的是蓝图原版还是拷贝；不是蓝图时为 undefined */
export const BLUEPRINT_KIND: InjectionKey<ComputedRef<BlueprintKind | undefined>> = Symbol('blueprint-kind');

/** 后端的依据（公开合同、LP 商店）；没有后端或请求失败时当作没查到 */
async function withSightings(flags: ReadonlyMap<number, number>): Promise<Map<number, BlueprintKinds>> {
  const ids = [...flags.keys()];
  const unknown = ids.filter((id) => {
    const kinds = blueprintKinds(flags.get(id)!);
    return !kinds.bp || !kinds.bpc;
  });
  const original = (typeId: number) => ({ typeId, copy: false });
  const copy = (typeId: number) => ({ typeId, copy: true });
  const [contracts, lpStore] = await Promise.all([
    unknown.length
      ? getContractPrices(unknown.flatMap((id) => [original(id), copy(id)])).catch(() => undefined)
      : undefined,
    Promise.all(unknown.map((id) => hasLpOffers(id).catch(() => false))),
  ]);
  return new Map(
    ids.map((id) => {
      const position = unknown.indexOf(id);
      return [
        id,
        blueprintKinds(flags.get(id)!, {
          original: contracts?.has(contractKey(original(id))),
          copy: contracts?.has(contractKey(copy(id))),
          lpStore: position >= 0 && lpStore[position],
        }),
      ];
    }),
  );
}

/** 一批蓝图各有没有原版和拷贝：先按 SDE 判断，后端的依据到了再补上 */
export function useBlueprintKinds(flags: Ref<ReadonlyMap<number, number>>) {
  const kinds = shallowRef<Map<number, BlueprintKinds>>(new Map());
  watch(
    flags,
    async (current) => {
      kinds.value = new Map([...current].map(([id, value]) => [id, blueprintKinds(value)]));
      if (current.size === 0) return;
      const full = await withSightings(current);
      if (flags.value === current) kinds.value = full;
    },
    { immediate: true },
  );
  return kinds;
}

/** 上次选的是原版还是拷贝（本次打开网页内有效），换到别的蓝图时尽量沿用 */
const choice = ref<{ typeID: number; kind: BlueprintKind }>();

/** 详情页的“原版 / 拷贝”切换 */
export function useBlueprintView(typeID: Ref<number | undefined>) {
  const flags = shallowRef<ReadonlyMap<number, number>>(new Map());
  watch(
    typeID,
    async (id) => {
      flags.value = new Map();
      if (id === undefined) return;
      const index = await loadVariationIndex().catch(() => undefined);
      const blueprint = index?.blueprints.get(id);
      if (blueprint && typeID.value === id) flags.value = new Map([[id, blueprint.flags]]);
    },
    { immediate: true },
  );
  const all = useBlueprintKinds(flags);
  const kinds = computed(() => (typeID.value === undefined ? undefined : all.value.get(typeID.value)));

  const kind = computed<BlueprintKind | undefined>(() => {
    if (!kinds.value) return undefined;
    // 在这个蓝图上亲手选的照办；从别的蓝图带过来的，没有依据时换成有依据的那种
    if (choice.value?.typeID === typeID.value) return choice.value?.kind;
    return shownKind(kinds.value, choice.value?.kind);
  });
  const canSwitch = computed(
    () => kinds.value !== undefined && !originalOnly(flags.value.get(typeID.value!) ?? 0, kinds.value),
  );
  const choose = (next: BlueprintKind) => {
    if (typeID.value !== undefined) choice.value = { typeID: typeID.value, kind: next };
  };
  return { kind, kinds, canSwitch, choose };
}
