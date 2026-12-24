/** 找最快路线要算几秒，放在 Worker 里，页面不卡 */
import { loadGateDistance } from '@/core/sde/gatePositions';
import { findFastest, type FastestInput, type FastestResult } from './fastest';

/** 距离函数传不过来，在这里自己取 */
export type FastestRequest = Omit<FastestInput, 'distance'>;
export type FastestReply = { result: FastestResult };

self.onmessage = async (event: MessageEvent<FastestRequest>) => {
  const distance = await loadGateDistance();
  const result = findFastest({ ...event.data, distance });
  self.postMessage({ result } satisfies FastestReply);
};
