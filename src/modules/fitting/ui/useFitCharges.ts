import { type SdeTypeDogma, getType, getTypeDogma } from '@/core/sde';
import { groupSlots } from '@/modules/fitting/domain/weaponGroups';
import { chargeFits, itemAt, setCharge } from '@/modules/fitting/domain/model';
import { computed, ref, watch } from 'vue';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitEdit } from '@/modules/fitting/ui/useFitEdit';

export type FitChargesDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'fit'
  | 'flash'
  | 'i18n'
  | 'primarySelected'
  | 'selectedDogma'
  | 'typeName'
  | 'mode'
  | 'showBrowser'
> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'>;

export function useFitCharges(deps: FitChargesDeps) {
  const {
    fit,
    flash,
    i18n,
    primarySelected,
    selectedDogma,
    typeName,
    mode,
    showBrowser,
    updateFit,
  } = deps;
  const chargeAttributes = (dogma: SdeTypeDogma | undefined) => {
    const attributes = new Map<number, number>(
      (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
    );
    return {
      groups: [604, 605, 606, 609, 610]
        .map((id) => attributes.get(id))
        .filter((value): value is number => value !== undefined),
      size: attributes.get(128),
    };
  };

  /** 弹药自身的 group/size，用于批量装载 */
  const chargeSpecOf = async (typeID: number) => {
    const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
    if (!type) {
      return undefined;
    }
    const size = dogma?.dogmaAttributes.find((entry) => entry.attributeID === 128)?.value;
    return { groupID: type.groupID, size };
  };

  /** 能装这种弹药的已装装备（类型）；查不到弹药时是 undefined */
  const chargeUsers = async (typeID: number): Promise<Set<number> | undefined> => {
    const spec = await chargeSpecOf(typeID);
    if (!spec) {
      return undefined;
    }
    const moduleIDs = [
      ...new Set(
        fit.value.items
          .filter((item) => ['high', 'medium', 'low'].includes(item.slot.type))
          .map((item) => item.type_id),
      ),
    ];
    const dogmas = new Map<number, SdeTypeDogma | undefined>();
    await Promise.all(
      moduleIDs.map(async (id) => {
        dogmas.set(id, await getTypeDogma(id).catch(() => undefined));
      }),
    );
    const fits = (id: number): boolean => {
      const dogma = dogmas.get(id);
      const attributes = new Map(
        (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
      );
      return groupsOf(attributes).length > 0 && chargeFits({ attributes }, spec);
    };
    return new Set(moduleIDs.filter(fits));
  };

  /** 拖到大圈空白：装进所有兼容的已装武器 */
  const applyChargeToAll = async (typeID: number) => {
    const users = await chargeUsers(typeID);
    if (!users) {
      return;
    }
    let applied = 0;
    const next = {
      ...fit.value,
      items: fit.value.items.map((item) => {
        if (!['high', 'medium', 'low'].includes(item.slot.type) || !users.has(item.type_id)) {
          return item;
        }
        applied += 1;
        return { ...item, charge: { type_id: typeID } };
      }),
    };
    if (applied === 0) {
      flash(i18n.t('fitting.window.noCompatibleCharge'));
      return;
    }
    updateFit(() => next, 'load charge');
  };

  const groupsOf = (attributes: Map<number, number>): number[] =>
    [604, 605, 606, 609, 610]
      .map((id) => attributes.get(id))
      .filter((value): value is number => value !== undefined);

  /** 当前选中的装备能装的弹药（用来过滤弹药标签） */
  const chargeContext = computed(() => {
    const slot = primarySelected.value;
    const item = slot ? itemAt(fit.value, slot.kind, slot.index) : undefined;
    if (!item || !selectedDogma.value) {
      return undefined;
    }
    const { groups, size } = chargeAttributes(selectedDogma.value);
    return groups.length > 0 ? { groups, size, moduleName: typeName(item.type_id) } : undefined;
  });

  /** 环里能装弹药的装备（按类型去重），弹药标签用它们的图标做过滤 */
  const chargeModules = ref<
    { typeID: number; groups: number[]; size?: number; moduleName: string }[]
  >([]);
  watch(
    () =>
      [
        ...new Set(
          fit.value.items
            .filter((i) => ['high', 'medium', 'low'].includes(i.slot.type))
            .map((i) => i.type_id),
        ),
      ].join(','),
    async (key) => {
      const ids = key ? key.split(',').map(Number) : [];
      const list = await Promise.all(
        ids.map(async (typeID) => {
          const { groups, size } = chargeAttributes(await getTypeDogma(typeID));
          return groups.length > 0
            ? { typeID, groups, size, moduleName: typeName(typeID) }
            : undefined;
        }),
      );
      chargeModules.value = list.filter(
        (entry): entry is NonNullable<typeof entry> => entry !== undefined,
      );
    },
    { immediate: true },
  );

  watch(
    () =>
      primarySelected.value
        ? itemAt(fit.value, primarySelected.value.kind, primarySelected.value.index)?.type_id
        : undefined,
    async (typeID) => {
      selectedDogma.value = typeID ? await getTypeDogma(typeID) : undefined;
    },
    { immediate: true },
  );

  const onCharge = (typeID: number) => {
    const slot = primarySelected.value;
    // 没有指定槽位时装到所有能装的装备上
    if (!slot || !itemAt(fit.value, slot.kind, slot.index)) {
      void applyChargeToAll(typeID);
    } else {
      updateFit((current) =>
        groupSlots(current, slot.kind, slot.index).reduce(
          (next, member) => setCharge(next, member.kind, member.index, typeID),
          current,
        ),
      );
    }
    if (mode.value === 'mobile') {
      showBrowser.value = false;
    }
  };
  return {
    chargeSpecOf,
    chargeUsers,
    applyChargeToAll,
    groupsOf,
    chargeContext,
    chargeModules,
    onCharge,
  };
}
