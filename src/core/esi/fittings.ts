import { esiAuthedGet, esiAuthedSend, isEsiRequestError, patchAuthedCache } from './authed';
import type { operations } from './schema';
import { SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE } from './scopes';
import type { EsiGet } from './types';

/**
 * 角色保存在游戏里的装配。ESI 只有读取、新建和删除，没有修改，也没有军团装配。
 *
 * - `GET /characters/{id}/fittings`：缓存 300 秒，过期前不重读；写入后直接改本机缓存。
 * - `POST /characters/{id}/fittings`、`DELETE /characters/{id}/fittings/{fitting_id}`。
 * - 限流组 `fitting`：15 分钟 150 个令牌，由 `esiFetch` 统一处理。
 */

export type EsiFitting = EsiGet<'/characters/{character_id}/fittings'>[number];

export type NewEsiFitting =
  operations['PostCharactersCharacterIdFittings']['requestBody']['content']['application/json'];

/** 规范里 POST 请求体的限制（兼容日期 2026-11-19；生成的类型里没有长度） */
export const FITTING_LIMITS = { name: 50, description: 500, items: 512 } as const;

const pathOf = (characterId: number) => `/characters/${characterId}/fittings/`;

export const listFittings = async (characterId: number): Promise<EsiFitting[]> =>
  (await esiAuthedGet<EsiFitting[]>(pathOf(characterId), { characterId, scope: SCOPE_FITTINGS_READ }))
    .data;

/** 新建装配，返回带编号的装配 */
export async function createFitting(
  characterId: number,
  fitting: NewEsiFitting,
): Promise<EsiFitting> {
  const { fitting_id } = await esiAuthedSend<{ fitting_id: number }>(
    'POST',
    pathOf(characterId),
    { characterId, scope: SCOPE_FITTINGS_WRITE },
    fitting,
  );
  const created: EsiFitting = { ...fitting, fitting_id };
  await patchAuthedCache<EsiFitting[]>(pathOf(characterId), characterId, (list) => [
    ...list,
    created,
  ]);
  return created;
}

/** 删除装配（不能撤销）；游戏里已经没有这一份时也算成功 */
export async function deleteFitting(characterId: number, fittingId: number): Promise<void> {
  try {
    await esiAuthedSend('DELETE', `${pathOf(characterId)}${fittingId}/`, {
      characterId,
      scope: SCOPE_FITTINGS_WRITE,
    });
  } catch (error) {
    if (!(isEsiRequestError(error) && error.kind === 'notFound')) {
      throw error;
    }
  }
  await patchAuthedCache<EsiFitting[]>(pathOf(characterId), characterId, (list) =>
    list.filter((entry) => entry.fitting_id !== fittingId),
  );
}

/**
 * 覆盖：先新建，拿到新编号后才删除旧的。新建失败时抛错，旧的不动；
 * 删除失败时两份都在，由 `deleteError` 说明。
 */
export async function replaceFitting(
  characterId: number,
  oldFittingId: number,
  fitting: NewEsiFitting,
): Promise<{ created: EsiFitting; deleteError?: unknown }> {
  const created = await createFitting(characterId, fitting);
  try {
    await deleteFitting(characterId, oldFittingId);
    return { created };
  } catch (deleteError) {
    return { created, deleteError };
  }
}

/** 写请求发出后没有得到明确结果（断网、5xx、响应读不出来）：服务器可能已经执行 */
export const isUnknownOutcome = (error: unknown): boolean =>
  !isEsiRequestError(error) || error.kind === 'network' || (error.status ?? 0) >= 500;
