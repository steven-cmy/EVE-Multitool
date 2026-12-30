// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h, reactive } from 'vue';
import { createI18n } from 'vue-i18n';
import { EsiRequestError } from '@/core/esi/authed';
import { SCOPE_SKILLS, SCOPE_STANDINGS } from '@/core/esi/scopes';
import { agentData } from '../../domain/__tests__/fixture';
import en from '../../i18n/en-US.json';
import { useAgentAccess } from '../useAgentAccess';
import { useAgentText } from '../useAgentText';

const esi = vi.hoisted(() => ({
  standings: vi.fn(),
  tokens: { activeCharacter: undefined as object | undefined, characters: [] },
}));
vi.mock('@/core/esi/social', () => ({
  loadStandings: esi.standings,
  loadSkills: async () => () => 0,
}));
vi.mock('@/core/sso/TokenStore', () => ({ useTokenStore: () => tokens }));
const tokens = reactive(esi.tokens);

const who = (id: number, scopes = [SCOPE_SKILLS, SCOPE_STANDINGS]) => ({
  id,
  name: `Pilot ${id}`,
  scopes,
  needsLogin: false,
});
const { byID } = agentData();

const start = async () => {
  let made!: ReturnType<typeof useAgentAccess> & ReturnType<typeof useAgentText>;
  const Host = defineComponent({
    setup() {
      made = { ...useAgentAccess(), ...useAgentText() };
      return () => h('div');
    },
  });
  const i18n = createI18n({
    legacy: false,
    locale: 'en-US',
    messages: {
      'en-US': { ...en, character: { errors: { rateLimited: 'wait {seconds}' } } },
    },
  });
  mount(Host, { global: { plugins: [i18n] } });
  await flushPromises();
  return made;
};

beforeEach(() => {
  setActivePinia(createPinia());
  tokens.activeCharacter = undefined;
  esi.standings.mockReset().mockResolvedValue([{ from_id: 100, standing: 4.466 }]);
});

it('权限不齐时不读 ESI，也不判断', async () => {
  tokens.activeCharacter = who(1, [SCOPE_SKILLS]);
  const access = await start();
  expect(access.authorized.value).toBe(false);
  expect(esi.standings).not.toHaveBeenCalled();
  expect(access.accessOf(byID.get(1)!)).toBeUndefined();
});

it('只判断普通和科研的，差多少往上取两位小数', async () => {
  tokens.activeCharacter = who(1);
  const { accessOf, accessText } = await start();
  expect(accessText(accessOf(byID.get(1)!)!)).toBe('Standing short by 0.54');
  expect(accessText(accessOf(byID.get(3)!)!)).toBe('Available');
  // 势力战争和史诗的不判断
  expect(accessOf(byID.get(6)!)).toBeUndefined();
  expect(accessOf(byID.get(7)!)).toBeUndefined();
  expect(accessText({ open: false })).toContain('-2');
});

it('换角色时重读；上一个角色晚到的结果不用', async () => {
  let late!: (rows: object[]) => void;
  esi.standings.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
  tokens.activeCharacter = who(1);
  const { accessOf } = await start();
  tokens.activeCharacter = who(2);
  await flushPromises();
  expect(esi.standings).toHaveBeenLastCalledWith(2);
  late([{ from_id: 100, standing: 10 }]);
  await flushPromises();
  expect(accessOf(byID.get(1)!)!.open).toBe(false);
});

it('读失败时写明原因，重试成功后恢复；登录失效改成要求重新授权', async () => {
  esi.standings.mockRejectedValueOnce(
    new EsiRequestError('rateLimited', '', { retryAfterSeconds: 30 }),
  );
  tokens.activeCharacter = who(1);
  const access = await start();
  expect(access.error.value).toBe('wait 30');
  expect(access.accessOf(byID.get(1)!)).toBeUndefined();
  await access.reload();
  expect(access.error.value).toBeUndefined();
  expect(access.accessOf(byID.get(1)!)).toBeTruthy();

  esi.standings.mockRejectedValueOnce(new EsiRequestError('unauthorized', ''));
  await access.reload();
  expect(access.refused.value).toBe(true);
  expect(access.error.value).toBeUndefined();
});
