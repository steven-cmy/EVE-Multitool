import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { probeBackend } from '@/core/backend';
import { createRoom, relayState } from '../relayApi';

const meta = (modules: { id: string; enabled: boolean }[]) => ({ ok: true, json: async () => ({ name: 'eve-multitool', api: 'v1', modules }) });

beforeEach(() => vi.stubEnv('VITE_BACKEND_BASE', 'http://backend.test'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('relayState', () => {
  it('says why rooms are unavailable', async () => {
    await probeBackend(async () => meta([{ id: 'market', enabled: true }]) as never);
    expect(relayState()).toBe('disabled');
    await probeBackend(async () => meta([{ id: 'relay', enabled: false }]) as never);
    expect(relayState()).toBe('disabled');
    await probeBackend(async () => {
      throw new Error('down');
    });
    expect(relayState()).toBe('offline');
    await probeBackend(async () => meta([{ id: 'relay', enabled: true }]) as never);
    expect(relayState()).toBe('ready');
    vi.stubEnv('VITE_BACKEND_BASE', '');
    expect(relayState()).toBe('none');
  });
});

describe('createRoom', () => {
  const answer = (status: number) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: status < 300, status, json: async () => ({ code: 'ABCD2345', hostToken: 't' }) })));

  it('maps the failures to a reason the page can explain', async () => {
    answer(404);
    await expect(createRoom()).rejects.toThrow('disabled');
    answer(429);
    await expect(createRoom()).rejects.toThrow('rate');
    answer(500);
    await expect(createRoom()).rejects.toThrow('failed');
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('net'))));
    await expect(createRoom()).rejects.toThrow('offline');
  });

  it('returns the room and remembers the host token for this tab', async () => {
    answer(200);
    expect((await createRoom()).code).toBe('ABCD2345');
    expect(sessionStorage.getItem('log-room-host-ABCD2345')).toBe('t');
  });
});
