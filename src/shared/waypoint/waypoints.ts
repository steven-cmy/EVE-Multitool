/**
 * 把路点写进游戏的自动导航（`POST /ui/autopilot/waypoint/`，需要 `esi-ui.write_waypoint.v1`）。
 * 顺序有意义，所以一个接一个发；第一个清掉原有路点。
 */
import { ESI_BASE, TENANT } from '@/core/esi/constants';
import { esiFetch } from '@/core/esi/rateLimit';

export class WaypointError extends Error {
  constructor(
    readonly status: number,
    readonly sent: number,
  ) {
    super(`ESI ${status}`);
  }
}

export type WaypointFailure = 'auth' | 'limited' | 'unavailable' | 'other';

/** ESI 返回码归类，界面按类给说明 */
export const waypointFailure = (status: number): WaypointFailure => {
  if (status === 401 || status === 403) return 'auth';
  if (status === 420 || status === 429) return 'limited';
  return status >= 500 ? 'unavailable' : 'other';
};

export interface SendOptions {
  /** true：追加在游戏现有路点后面；否则第一个会清掉原有路点 */
  append?: boolean;
  onProgress?: (sent: number) => void;
  fetchImpl?: typeof esiFetch;
}

/** 目的地是星系、NPC 空间站或玩家建筑的 ID；返回最后一次请求的状态码 */
export async function sendWaypoints(
  accessToken: string,
  destinationIDs: number[],
  { append = false, onProgress, fetchImpl = esiFetch }: SendOptions = {},
): Promise<number> {
  let status = 0;
  for (const [index, id] of destinationIDs.entries()) {
    const query = new URLSearchParams({
      add_to_beginning: 'false',
      clear_other_waypoints: String(!append && index === 0),
      destination_id: String(id),
      datasource: TENANT,
    });
    const response = await fetchImpl(`${ESI_BASE}/ui/autopilot/waypoint/?${query}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) throw new WaypointError(response.status, index);
    status = response.status;
    onProgress?.(index + 1);
  }
  return status;
}
