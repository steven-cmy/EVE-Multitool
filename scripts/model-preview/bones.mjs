/**
 * 一件东西跟着哪根骨骼动，`undefined` 是固定在船体上不动。配方里没写编号和写了 0 不是一回事。
 * 规则对照 carbonengine/trinity 的 EveSOF（MIT）。纯函数。
 */

/** 自己带编号的：贴花、徽标、灯。没写的不跟 */
export const ownBone = (index) => ((index ?? -1) < 0 ? undefined : index);

/**
 * 成组的：灯、面片、探照灯、光雾。整组标了 `skinned` 才跟
 * @param fallback 没写编号时跟哪一根
 */
export const skinnedBone = (set, item, fallback) =>
  set.skinned === true ? ownBone(item.boneIndex ?? fallback) : undefined;
