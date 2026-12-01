// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { resolveConfig } from 'vite';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));

describe('部署 base', () => {
  // history 路由下，相对 base（'./'）会让深链接把静态资源和 sde/*.json 解析到子路径下，
  // 服务器回退成 index.html，页面白屏或报 JSON.parse 错误
  it.each(['build', 'serve'] as const)('%s 时是绝对路径', async (command) => {
    const config = await resolveConfig({ root, logLevel: 'silent' }, command, 'production');
    expect(config.base.startsWith('/')).toBe(true);
    expect(new URL(`${config.base}sde/index.json`, 'http://host/group/39').pathname).toBe(
      '/sde/index.json',
    );
  }, 30_000);
});
