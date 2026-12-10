import { describe, expect, it } from 'vitest';
import { createCapability } from '../registry';

describe('createCapability', () => {
  it('uses the default provider until another one is selected', () => {
    const cap = createCapability('demo', 'a', { v: 1 });
    expect(cap.current().v).toBe(1);
    cap.register('b', { v: 2 });
    expect(cap.current().v).toBe(1);
    cap.use('b');
    expect(cap.current().v).toBe(2);
    expect(cap.currentId()).toBe('b');
    expect(cap.ids()).toEqual(['a', 'b']);
  });

  it('rejects an unregistered provider', () => {
    const cap = createCapability('demo', 'a', 1);
    expect(() => cap.use('x')).toThrow(/not registered/);
  });
});
