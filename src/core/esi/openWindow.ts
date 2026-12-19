/**
 * 在游戏客户端里打开窗口：`POST /ui/openwindow/contract/?contract_id=…`
 * （ESI operationId `PostUiOpenwindowContract`，需要 `esi-ui.open_window.v1`，成功返回 204，
 * 限速组 `ui`：15 分钟 900 个令牌，由 `esiFetch` 统一处理）。只做这一个操作。
 */
import { ESI_BASE, TENANT } from '@/core/esi/constants';
import { esiFetch } from '@/core/esi/rateLimit';

export class OpenWindowError extends Error {
  constructor(readonly status: number) {
    super(`ESI ${status}`);
  }
}

export type OpenWindowFailure = 'auth' | 'limited' | 'unavailable' | 'other';

/** ESI 返回码归类，界面按类给说明（与路点同一口径） */
export const openWindowFailure = (status: number): OpenWindowFailure => {
  if (status === 401 || status === 403) return 'auth';
  if (status === 420 || status === 429) return 'limited';
  return status >= 500 ? 'unavailable' : 'other';
};

/** 返回状态码（成功是 204）；非 2xx 抛 `OpenWindowError` */
export async function openContractWindow(
  accessToken: string,
  contractId: number,
  fetchImpl: typeof esiFetch = esiFetch,
): Promise<number> {
  const query = new URLSearchParams({ contract_id: String(contractId), datasource: TENANT });
  const response = await fetchImpl(`${ESI_BASE}/ui/openwindow/contract/?${query}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new OpenWindowError(response.status);
  return response.status;
}

/**
 * 在游戏里打开角色、军团或联盟的信息窗口：`POST /ui/openwindow/information/?target_id=…`
 * （ESI operationId `PostUiOpenwindowInformation`，同样需要 `esi-ui.open_window.v1`，成功返回 204）。
 */
export async function openInformationWindow(
  accessToken: string,
  targetId: number,
  fetchImpl: typeof esiFetch = esiFetch,
): Promise<number> {
  const query = new URLSearchParams({ target_id: String(targetId), datasource: TENANT });
  const response = await fetchImpl(`${ESI_BASE}/ui/openwindow/information/?${query}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new OpenWindowError(response.status);
  return response.status;
}
