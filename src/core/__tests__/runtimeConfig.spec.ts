import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  backendBaseConfig,
  iconServiceBase,
  iconServiceFallbackBase,
  ssoClientId,
  statusUrl,
} from '../runtimeConfig';

// 测试环境是 node，没有 window：用 stubGlobal 模拟 config.js 执行后的页面
const setConfig = (value: unknown) => {
  vi.stubGlobal('window', { __EVE_CONFIG__: value });
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('运行时配置', () => {
  it('没有 config.js 或是空对象时全部退回构建时的值', () => {
    vi.stubEnv('VITE_EVE_ESI_CLIENT_ID', 'build-id');
    vi.stubEnv('VITE_STATUS_URL', 'https://status.build/');
    vi.stubEnv('VITE_BACKEND_BASE', 'https://api.build///');
    vi.stubEnv('VITE_ICON_SERVICE_BASE', 'https://icons.build/');
    vi.stubEnv('VITE_ICON_SERVICE_FALLBACK_BASE', '');
    for (const config of [undefined, {}, null, 'text', 42]) {
      setConfig(config);
      expect(ssoClientId()).toBe('build-id');
      expect(statusUrl()).toBe('https://status.build/');
      expect(backendBaseConfig()).toBe('https://api.build');
      expect(iconServiceBase()).toBe('https://icons.build');
      expect(iconServiceFallbackBase()).toBe('');
    }
  });

  it('没有 window（非浏览器环境）也不报错', () => {
    vi.stubEnv('VITE_EVE_ESI_CLIENT_ID', 'build-id');
    expect(ssoClientId()).toBe('build-id');
  });

  it('运行时的值优先，地址去掉结尾斜杠（状态页链接保持原样）', () => {
    vi.stubEnv('VITE_EVE_ESI_CLIENT_ID', 'build-id');
    vi.stubEnv('VITE_BACKEND_BASE', 'https://api.build');
    setConfig({
      ssoClientId: 'run-id_1',
      statusUrl: 'https://status.run/page/',
      backendBase: 'https://api.run//',
      iconServiceBase: ' https://icons.run/v1/icons/ ',
      iconServiceFallbackBase: 'https://icons2.run',
    });
    expect(ssoClientId()).toBe('run-id_1');
    expect(statusUrl()).toBe('https://status.run/page/');
    expect(backendBaseConfig()).toBe('https://api.run');
    expect(iconServiceBase()).toBe('https://icons.run/v1/icons');
    expect(iconServiceFallbackBase()).toBe('https://icons2.run');
  });

  it('不合法的运行时值被忽略，退回构建时的值', () => {
    vi.stubEnv('VITE_EVE_ESI_CLIENT_ID', 'build-id');
    vi.stubEnv('VITE_STATUS_URL', 'https://status.build/');
    vi.stubEnv('VITE_BACKEND_BASE', 'https://api.build');
    setConfig({
      ssoClientId: 'a"b',
      statusUrl: 'javascript:alert(1)',
      backendBase: 'ftp://x',
      iconServiceBase: 123,
      iconServiceFallbackBase: 'https://x/"onerror="',
    });
    expect(ssoClientId()).toBe('build-id');
    expect(statusUrl()).toBe('https://status.build/');
    expect(backendBaseConfig()).toBe('https://api.build');
    expect(iconServiceBase()).toBe('');
    expect(iconServiceFallbackBase()).toBe('');
  });

  it('地址类的值写 none 表示运行时关闭，不再退回构建时的地址', () => {
    vi.stubEnv('VITE_STATUS_URL', 'https://status.build/');
    vi.stubEnv('VITE_BACKEND_BASE', 'https://api.build');
    vi.stubEnv('VITE_ICON_SERVICE_BASE', 'https://icons.build');
    setConfig({ statusUrl: 'None', backendBase: 'none', iconServiceBase: 'none' });
    expect(statusUrl()).toBe('');
    expect(backendBaseConfig()).toBe('');
    expect(iconServiceBase()).toBe('');
  });

  it('构建时的状态页链接不是 http(s) 时不显示', () => {
    vi.stubEnv('VITE_STATUS_URL', 'javascript:alert(1)');
    expect(statusUrl()).toBe('');
  });
});
