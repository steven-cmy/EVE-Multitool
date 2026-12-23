// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEngineClient } from '../engine/client';

/** 假 Worker：记录收到的消息；init 要等测试放行才回 ready，模拟 wasm 还在加载 */
class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  messages: { type: string; id?: number }[] = [];

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: { type: string; id?: number }) {
    this.messages.push(message);
  }

  terminate() {}

  reply(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
}

describe('引擎客户端', () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal('Worker', FakeWorker);
  });

  afterEach(() => {
    getEngineClient().dispose();
    vi.unstubAllGlobals();
  });

  it('引擎没就绪时导入先触发初始化，ready 之后才把导入发给 Worker', async () => {
    const pending = getEngineClient().importFit('eft', '[Rifter, x]', {});
    await Promise.resolve();

    const worker = FakeWorker.instances[0]!;
    expect(worker.messages.map((message) => message.type)).toEqual(['init']);

    worker.reply({ type: 'ready' });
    await vi.waitFor(() => expect(worker.messages.map((m) => m.type)).toEqual(['init', 'import']));

    const id = worker.messages[1]!.id;
    worker.reply({ type: 'imported', id, fit: { items: [] }, skipped: [] });
    await expect(pending).resolves.toEqual({ fit: { items: [] }, skipped: [] });
  });

  it('初始化失败时导入报出真实原因，不会把请求发给没就绪的 Worker', async () => {
    const pending = getEngineClient().importFit('eft', '[Rifter, x]', {});
    await Promise.resolve();

    const worker = FakeWorker.instances[0]!;
    worker.reply({ type: 'error', message: 'wasm init failed' });

    await expect(pending).rejects.toThrow('wasm init failed');
    expect(worker.messages.map((message) => message.type)).toEqual(['init']);
  });
});
