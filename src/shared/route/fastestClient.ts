import type { FastestResult } from './fastest';
import type { FastestReply, FastestRequest } from './fastest.worker';

/** 开始找；cancel 以后不再有结果 */
export function runFastest(request: FastestRequest): {
  result: Promise<FastestResult>;
  cancel: () => void;
} {
  const worker = new Worker(new URL('./fastest.worker.ts', import.meta.url), { type: 'module' });
  const result = new Promise<FastestResult>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<FastestReply>) => resolve(event.data.result);
    worker.onerror = (event) => reject(new Error(event.message || 'route worker failed'));
  });
  worker.postMessage(request);
  return { result, cancel: () => worker.terminate() };
}
