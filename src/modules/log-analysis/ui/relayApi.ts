import { backendBase, backendMeta, backendState, backendUrl } from '@/core/backend';

export interface CreatedRoom {
  code: string;
  hostToken: string;
}

/** 房间功能的可用状态：没配后端、探测中、后端连不上、后端没启用 relay 模块、可用。 */
export type RelayState = 'none' | 'checking' | 'offline' | 'disabled' | 'ready';

export function relayState(): RelayState {
  if (!backendBase()) return 'none';
  const state = backendState.value;
  if (state === 'checking' || state === 'disabled') return 'checking';
  if (state === 'offline') return 'offline';
  return backendMeta.value?.modules.some((m) => m.id === 'relay' && m.enabled) ? 'ready' : 'disabled';
}

const hostKey = (code: string) => `log-room-host-${code.toUpperCase()}`;

/** 房主令牌只放在本标签页的 sessionStorage 里。 */
export const rememberHostToken = (code: string, token: string): void => sessionStorage.setItem(hostKey(code), token);
export const hostTokenOf = (code: string): string | undefined => sessionStorage.getItem(hostKey(code)) ?? undefined;
export const relayAvailable = (): boolean => relayState() === 'ready';

/** 失败原因：`disabled` 后端没有这个接口（没启用或版本太旧），`offline` 连不上，`rate` 创建太频繁。 */
export type RoomErrorKind = 'disabled' | 'offline' | 'rate' | 'failed';

export async function createRoom(): Promise<CreatedRoom> {
  let res: Response;
  try {
    res = await fetch(backendUrl('/v1/relay/rooms'), { method: 'POST' });
  } catch {
    throw new Error('offline' satisfies RoomErrorKind);
  }
  if (!res.ok) throw new Error((res.status === 404 ? 'disabled' : res.status === 429 ? 'rate' : 'failed') satisfies RoomErrorKind);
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
