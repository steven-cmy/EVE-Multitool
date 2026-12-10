/** 一个最小的并发限制器（不引入 p-limit） */
export interface Limiter {
  run: <T>(task: () => Promise<T>) => Promise<T>;
}

export function createLimiter(concurrency: number): Limiter {
  const max = Math.max(1, Math.floor(concurrency));
  let active = 0;
  const queue: (() => void)[] = [];

  const release = () => {
    active--;
    const next = queue.shift();
    if (next) {
      next();
    }
  };

  return {
    run<T>(task: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const start = () => {
          active++;
          Promise.resolve()
            .then(task)
            .then(resolve, reject)
            .finally(release);
        };

        if (active < max) {
          start();
        } else {
          queue.push(start);
        }
      });
    },
  };
}

/**
 * ESI 市场订单共享的限制器。
 * 官方限流：market-order 组 12000 令牌 / 15 分钟，每个成功请求消耗 2 个；并发 6 足够且安全。
 */
export const marketLimiter = createLimiter(6);

/** SDE 是静态文件服务，没有公开配额；限制并发避免一次打出几百个请求 */
export const sdeLimiter = createLimiter(8);

/**
 * 后端没应答、退回直连 CCP 时用的限制器：并发 2、两次开始之间至少隔 250ms（约每秒 4 次），
 * 后端故障时不会让每个用户都对着 CCP 猛冲。
 */
export const sdeFallbackLimiter = createLimiter(2);
export const SDE_FALLBACK_GAP_MS = 250;
