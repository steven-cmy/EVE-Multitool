import { backendBase, backendUrl } from '@/core/backend';

export interface CreatedRoom {
  code: string;
  hostToken: string;
}

const hostKey = (code: string) => `log-room-host-${code.toUpperCase()}`;

/** 房主令牌只放在本标签页的 sessionStorage 里。 */
export const rememberHostToken = (code: string, token: string): void => sessionStorage.setItem(hostKey(code), token);
export const hostTokenOf = (code: string): string | undefined => sessionStorage.getItem(hostKey(code)) ?? undefined;
export const relayAvailable = (): boolean => !!backendBase();

export async function createRoom(): Promise<CreatedRoom> {
  const res = await fetch(backendUrl('/v1/relay/rooms'), { method: 'POST' });
  if (!res.ok) throw new Error(res.status === 429 ? 'rate' : 'failed');
  const body = (await res.json()) as CreatedRoom;
  rememberHostToken(body.code, body.hostToken);
  return body;
}

export async function roomExists(code: string): Promise<boolean> {
  const res = await fetch(backendUrl(`/v1/relay/rooms/${code.toUpperCase()}`));
  return res.ok;
}

async function hostPost(code: string, action: 'kick' | 'close', body?: unknown): Promise<boolean> {
  const token = hostTokenOf(code);
  if (!token) return false;
  const res = await fetch(backendUrl(`/v1/relay/rooms/${code.toUpperCase()}/${action}`), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.ok;
}

export const kickMember = (code: string, char: string) => hostPost(code, 'kick', { char });
export const closeRoom = (code: string) => hostPost(code, 'close');
