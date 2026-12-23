import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import {
  findTypeByExactName,
  getDogmaAttributes,
  getTypeDogma,
  loadMutaplasmids,
  type Mutaplasmid,
} from '@/core/sde';
import type { EftFit, EftMutation } from '@/modules/fitting/domain/eft';
import { mutatedValues, type RolledMutation } from '@/modules/fitting/domain/exportDetails';
import {
  completeRolls,
  mutaplasmidByID,
  withMutation,
} from '@/modules/fitting/domain/mutation';

export interface ResolvedMutation {
  /** 突变后的深渊装备 typeID */
  resultType: number;
  mutaplasmid: Mutaplasmid;
  mutation: RolledMutation;
}

/** 认不出来的原因：基础装备、突变质体，或者这个质体不能用在这件装备上 */
export type MutationProblem = 'base' | 'mutaplasmid' | 'mismatch';

export const baseValues = async (typeID: number): Promise<Map<number, number>> =>
  new Map(
    ((await getTypeDogma(typeID))?.dogmaAttributes ?? []).map((entry) => [
      entry.attributeID,
      entry.value,
    ]),
  );

/** 由基础装备、质体和（可能不全的）突变数值组出完整的突变信息 */
export async function rollMutation(
  base: number,
  mutaplasmidID: number,
  rolls?: ReadonlyMap<number, number>,
  exact = false,
): Promise<ResolvedMutation | MutationProblem> {
  const found = mutaplasmidByID(await loadMutaplasmids(), mutaplasmidID);
  if (!found) {
    return 'mutaplasmid';
  }
  if (!found.mutaplasmid.bases.includes(base)) {
    return 'mismatch';
  }
  const values = await baseValues(base);
  const attributes = completeRolls(found.mutaplasmid, (id) => values.get(id), rolls, exact);
  return { ...found, mutation: { base, attributes, mutaplasmid: mutaplasmidID } };
}

/** 文本里的突变段（名字）→ 突变信息；不认识的属性忽略，和 PyFa 一样 */
export async function resolveMutation(
  source: Pick<EftMutation, 'baseName' | 'mutaplasmidName' | 'attributes'>,
): Promise<ResolvedMutation | MutationProblem> {
  const [base, mutaplasmid, table] = await Promise.all([
    findTypeByExactName(source.baseName),
    findTypeByExactName(source.mutaplasmidName),
    getDogmaAttributes(),
  ]);
  if (!base) {
    return 'base';
  }
  if (!mutaplasmid) {
    return 'mutaplasmid';
  }
  const ids = new Map([...table].map(([id, row]) => [row.name, id]));
  const rolls = new Map<number, number>();
  for (const { name, value } of source.attributes) {
    const id = ids.get(name);
    if (id !== undefined) {
      rolls.set(id, value);
    }
  }
  return rollMutation(base, mutaplasmid, rolls);
}

/**
 * 引擎导入 EFT 时丢掉的突变信息补回来：装备记上用的是哪种质体；
 * 无人机从原版那一组里分出来（引擎能计算突变无人机，但它的 EFT 解析不认）。
 * `unresolved` 是认不出突变、仍按原版处理的无人机组数。
 */
export async function attachEftMutations(
  fit: Fit,
  parsed: EftFit,
): Promise<{ fit: Fit; unresolved: number }> {
  const references = parsed.blocks.flat().filter((line) => line.mutationIndex !== undefined);
  if (references.length === 0) {
    return { fit, unresolved: 0 };
  }
  const resolved = new Map<number, ResolvedMutation>();
  await Promise.all(
    parsed.mutations.map(async (entry) => {
      const result = await resolveMutation(entry).catch(() => 'base' as const);
      if (typeof result === 'object') {
        resolved.set(entry.index, result);
      }
    }),
  );

  const same = (item: FitItem, candidate: ResolvedMutation): boolean => {
    const rolls = candidate.mutation.attributes as Record<number, number>;
    return (
      item.type_id === candidate.resultType &&
      item.mutation?.base === candidate.mutation.base &&
      [...mutatedValues(item)].every(
        ([id, value]) => rolls[id] !== undefined && Math.abs(rolls[id] - value) < 1e-6,
      )
    );
  };
  let items = fit.items.map((item) => {
    const match = item.mutation && [...resolved.values()].find((entry) => same(item, entry));
    return match
      ? { ...item, mutation: { ...item.mutation!, mutaplasmid: match.mutaplasmid.id } }
      : item;
  });

  let unresolved = 0;
  for (const line of references) {
    const count = /\s+x(\d+)$/i.exec(line.name);
    if (!count) {
      continue;
    }
    const mutation = resolved.get(line.mutationIndex!);
    const quantity = Number(count[1]);
    const stack =
      mutation &&
      items.find(
        (item) =>
          item.slot.type === 'drone_bay' &&
          !item.mutation &&
          item.type_id === mutation.mutation.base &&
          (item.quantity ?? 1) >= quantity,
      );
    if (!mutation || !stack) {
      unresolved++;
      continue;
    }
    const mutated = withMutation({ ...stack, quantity }, mutation.resultType, mutation.mutation);
    const rest = (stack.quantity ?? 1) - quantity;
    items = items.flatMap((item) =>
      item !== stack ? [item] : rest > 0 ? [{ ...stack, quantity: rest }, mutated] : [mutated],
    );
  }
  return { fit: { ...fit, items }, unresolved };
}
