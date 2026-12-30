import { isEsiRequestError } from '@/core/esi/authed';
import { isUnknownOutcome } from '@/core/esi/fittings';
import { isMailRefused } from '@/core/esi/mail';

/** 写进游戏的三种请求 */
export type SendKind = 'mail' | 'window' | 'fleet';

export interface SendProblem {
  /** `textEditor.send.problem.<key>` */
  key: 'rateLimited' | 'auth' | 'fleetGone' | 'refused' | `unknown.${SendKind}`;
  params: { seconds?: number; reason?: string };
}

/** 写请求失败后告诉用户什么。没有得到明确结果的都算“可能已经写进去”，由用户到游戏里看 */
export function sendProblem(kind: SendKind, error: unknown): SendProblem {
  const esi = isEsiRequestError(error) ? error : undefined;
  const reason = esi?.reason ?? (error instanceof Error ? error.message : String(error));
  if (esi?.kind === 'rateLimited') {
    return { key: 'rateLimited', params: { seconds: esi.retryAfterSeconds ?? 60 } };
  }
  if (isMailRefused(error)) return { key: 'refused', params: { reason } };
  if (isUnknownOutcome(error)) return { key: `unknown.${kind}`, params: { reason } };
  if (esi?.kind === 'unauthorized' || esi?.kind === 'missingScope') {
    return { key: 'auth', params: { reason } };
  }
  if (kind === 'fleet' && esi?.kind === 'notFound') return { key: 'fleetGone', params: {} };
  return { key: 'refused', params: { reason } };
}
