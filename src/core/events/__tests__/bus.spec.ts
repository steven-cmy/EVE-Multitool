import { describe, expect, it, vi } from 'vitest';
import { emit, hasListeners, on } from '../bus';

describe('事件总线', () => {
  it('订阅后能收到载荷，取消订阅后收不到', () => {
    const handler = vi.fn();
    const off = on('items:appraise', handler);
    emit('items:appraise', { items: [{ name: 'Tritanium', quantity: 5 }] });
    expect(handler).toHaveBeenCalledWith({ items: [{ name: 'Tritanium', quantity: 5 }] });
    off();
    emit('items:appraise', { items: [] });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('hasListeners 反映当前有没有订阅者', () => {
    expect(hasListeners('items:appraise')).toBe(false);
    const off = on('items:appraise', () => {});
    expect(hasListeners('items:appraise')).toBe(true);
    off();
    expect(hasListeners('items:appraise')).toBe(false);
  });

  it('一个处理函数抛错不影响其他处理函数', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ok = vi.fn();
    const offBad = on('items:appraise', () => {
      throw new Error('boom');
    });
    const offOk = on('items:appraise', ok);
    emit('items:appraise', { items: [] });
    expect(ok).toHaveBeenCalled();
    offBad();
    offOk();
    error.mockRestore();
  });
});
