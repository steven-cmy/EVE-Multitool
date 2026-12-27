// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import {
  authNeed,
  authPrompt,
  closeAuth,
  rememberResume,
  settleResume,
  useAuth,
  useAuthResume,
} from '../authPrompt';

const row = (id: number, scopes: string[], needsLogin = false) => ({
  id,
  name: `Pilot ${id}`,
  scopes,
  needsLogin,
});
const tokens = { activeCharacter: undefined as ReturnType<typeof row> | undefined, characters: [] as ReturnType<typeof row>[] };
vi.mock('../TokenStore', () => ({ useTokenStore: () => tokens }));

beforeEach(() => {
  closeAuth();
  settleResume(false);
  tokens.characters = [row(1, ['a']), row(2, ['a', 'b'])];
  tokens.activeCharacter = tokens.characters[0];
});

describe('authNeed', () => {
  it('分清没登录、登录失效和缺权限', () => {
    expect(authNeed(undefined, ['a'])).toBe('login');
    expect(authNeed(row(1, ['a'], true), ['a'])).toBe('expired');
    expect(authNeed(row(1, ['a']), ['a', 'b'])).toBe('grant');
    expect(authNeed(row(1, ['a', 'b']), ['a', 'b'])).toBeUndefined();
  });
});

describe('ensure', () => {
  it('权限齐全时放行，不弹说明', () => {
    expect(useAuth().ensure({ scopes: ['a'], reason: 'x' })).toBe(true);
    expect(authPrompt.value).toBeUndefined();
  });

  it('缺权限时请求授权；指定角色时看那个角色', () => {
    const { ensure } = useAuth();
    expect(ensure({ scopes: ['b'], reason: 'x', characterId: 2 })).toBe(true);
    expect(ensure({ scopes: ['b'], reason: 'x' })).toBe(false);
    expect(authPrompt.value).toMatchObject({ scopes: ['b'], reason: 'x' });
  });
});

describe('授权后接着做', () => {
  const listen = (accept?: (payload: number) => boolean) => {
    const run = vi.fn();
    const scope = effectScope();
    scope.run(() => useAuthResume<number>('open', run, accept));
    return { run, stop: () => scope.stop() };
  };

  it('授权成功后只执行一次', () => {
    rememberResume({ action: 'open', payload: 5 });
    settleResume(true);
    const first = listen();
    const second = listen();
    expect(first.run).toHaveBeenCalledExactlyOnceWith(5);
    expect(second.run).not.toHaveBeenCalled();
  });

  it('授权失败、动作不同、过了时限都不执行', () => {
    rememberResume({ action: 'open', payload: 5 });
    settleResume(false);
    expect(listen().run).not.toHaveBeenCalled();

    rememberResume({ action: 'other' });
    settleResume(true);
    expect(listen().run).not.toHaveBeenCalled();

    vi.useFakeTimers();
    rememberResume({ action: 'open', payload: 5 });
    settleResume(true);
    vi.advanceTimersByTime(31_000);
    expect(listen().run).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('不归自己处理的留给别的组件', () => {
    rememberResume({ action: 'open', payload: 5 });
    settleResume(true);
    expect(listen((id) => id === 9).run).not.toHaveBeenCalled();
    expect(listen((id) => id === 5).run).toHaveBeenCalledOnce();
  });

  it('没有要接着做的操作时，清掉上一次留下的', () => {
    rememberResume({ action: 'open', payload: 5 });
    rememberResume(undefined);
    settleResume(true);
    expect(listen().run).not.toHaveBeenCalled();
  });
});
