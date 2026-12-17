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

export async function sendWaypoints(
  accessToken: string,
  systemIDs: number[],
  onProgress?: (sent: number) => void,
  fetchImpl: typeof esiFetch = esiFetch,
): Promise<void> {
  for (const [index, id] of systemIDs.entries()) {
    const query = new URLSearchParams({
      add_to_beginning: 'false',
      clear_other_waypoints: String(index === 0),
      destination_id: String(id),
      datasource: TENANT,
    });
    const response = await fetchImpl(`${ESI_BASE}/ui/autopilot/waypoint/?${query}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) throw new WaypointError(response.status, index);
    onProgress?.(index + 1);
  }
}
