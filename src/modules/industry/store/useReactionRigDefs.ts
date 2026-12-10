import { shallowRef } from 'vue';
import { loadSdeLists } from '@/core/sde';
import {
  REACTION_RIGS,
  getReactionRigDefs,
  mergeReactionRigDefs,
  reactionRigDefsFromRows,
  setReactionFormulaKinds,
  setReactionRigDefs,
  type ReactionRigDef,
} from '@/modules/industry/domain/jobs/reaction/reaction';

/**
 * 反应改装件清单：以 SDE 为准（清单索引按属性 2713 / 2714 收录），读到前、读不到时用写死的后备。
 * 读到后同时登记到 setReactionRigDefs（给不在组件里的代码，如设置解析用），并登记配方组 → 反应类型。
 * 用到配方类型的页面在读配方前先 await ensureReactionRigDefs()，保证类型按 SDE 分。
 */
const defs = shallowRef<readonly ReactionRigDef[]>(getReactionRigDefs());
let loading: Promise<readonly ReactionRigDef[]> | undefined;

export function ensureReactionRigDefs(): Promise<readonly ReactionRigDef[]> {
  loading ??= loadSdeLists().then((lists) => {
    if (!lists) {
      loading = undefined; // 没读到：下次再试，这次继续用后备
      return getReactionRigDefs();
    }
    const merged = mergeReactionRigDefs(reactionRigDefsFromRows(lists.reactionRigs ?? []), REACTION_RIGS);
    setReactionRigDefs(merged);
    setReactionFormulaKinds(lists.reactionFormulaKinds ?? {});
    defs.value = merged;
    return merged;
  });
  return loading;
}

export function useReactionRigDefs() {
  void ensureReactionRigDefs();
  return defs;
}
