import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { SCOPE_WAYPOINT } from '@/core/esi/scopes';
import { authPrompt, closeAuth } from '@/core/sso/authPrompt';
import { useSendWaypoints } from '../useSendWaypoints';
import { sendWaypoints, WaypointError } from '../waypoints';

vi.mock('vue-i18n', async (original) => ({
  ...(await original<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}));
const pilot = { id: 1, name: 'Pilot', scopes: [] as string[] };
vi.mock('@/core/sso/TokenStore', () => ({
  useTokenStore: () => ({
    activeCharacter: pilot,
    hasScope: (_: number, scope: string) => pilot.scopes.includes(scope),
    getValidAccessToken: async () => 'token',
  }),
}));
vi.mock('../waypoints', async (original) => ({
  ...(await original<typeof import('../waypoints')>()),
  sendWaypoints: vi.fn(async () => 204),
}));
const sent = vi.mocked(sendWaypoints);
const setup = () => effectScope().run(() => useSendWaypoints())!;
const STRUCTURE = 1_040_000_000_001;

beforeEach(() => {
  closeAuth();
  pilot.scopes = [SCOPE_WAYPOINT];
  sent.mockReset().mockResolvedValue(204);
});

describe('useSendWaypoints', () => {
  it('缺授权时不发送，只提示授权', async () => {
    pilot.scopes = [];
    const api = setup();
    await api.send({ targets: [30000142], append: false });
    expect(sent).not.toHaveBeenCalled();
    expect(authPrompt.value).toMatchObject({ scopes: [SCOPE_WAYPOINT], reason: 'waypoint.authReason' });
  });

  it('ESI 不接受建筑时改发星系', async () => {
    sent.mockRejectedValueOnce(new WaypointError(404, 0));
    const api = setup();
    await api.send({ targets: [STRUCTURE], fallback: 30000142, append: false });
    expect(sent.mock.calls.map((call) => call[1])).toEqual([[STRUCTURE], [30000142]]);
    expect(api.message.value).toBe('waypoint.done');
  });

  it('限速或登录失败时不改发，直接说明', async () => {
    sent.mockRejectedValueOnce(new WaypointError(403, 0));
    const api = setup();
    await api.send({ targets: [STRUCTURE], fallback: 30000142, append: false });
    expect(sent).toHaveBeenCalledTimes(1);
    expect(authPrompt.value).toMatchObject({ refused: true });
  });
});
