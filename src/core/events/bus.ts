import { reactive } from 'vue';
import type { AppEventName, AppEvents } from './events';

type Handler<K extends AppEventName> = (payload: AppEvents[K]) => void;

const handlers = new Map<AppEventName, Set<Handler<AppEventName>>>();
/** 订阅者数量：做成响应式，模块开关变化时界面能跟着显示/隐藏按钮 */
const counts = reactive<Record<string, number>>({});

/** 订阅事件；返回取消订阅的函数 */
export const on = <K extends AppEventName>(name: K, handler: Handler<K>): (() => void) => {
  const set = handlers.get(name) ?? new Set();
  handlers.set(name, set);
  set.add(handler as Handler<AppEventName>);
  counts[name] = set.size;
  return () => {
    set.delete(handler as Handler<AppEventName>);
    counts[name] = set.size;
  };
};

/** 发出事件；一个处理函数出错不影响其他处理函数 */
export const emit = <K extends AppEventName>(name: K, payload: AppEvents[K]): void => {
  for (const handler of [...(handlers.get(name) ?? [])]) {
    try {
      (handler as Handler<K>)(payload);
    } catch (error) {
      console.error(`[events] handler for ${name} failed:`, error);
    }
  }
};

/** 有没有人处理这个事件；没有就别显示触发它的按钮 */
export const hasListeners = (name: AppEventName): boolean => (counts[name] ?? 0) > 0;
