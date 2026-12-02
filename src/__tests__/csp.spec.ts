// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveConfig, type Plugin } from 'vite';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const html = readFileSync(`${root}index.html`, 'utf8');

const built = async () => {
  const config = await resolveConfig({ root, logLevel: 'silent' }, 'build', 'production');
  const plugin = config.plugins.find((p: Plugin) => p.name === 'eve-csp') as Plugin;
  const hook = plugin.transformIndexHtml as { handler: (html: string) => string };
  return hook.handler(html);
};

const metaCsp = (text: string) =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(text)?.[1] ?? '';

describe('内容安全策略', () => {
  it('构建出的 index.html 带 CSP meta，且脚本只允许自己', async () => {
    const csp = metaCsp(await built());
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self' https://esi.evetech.net https://login.eveonline.com");
  });

  it('开发服务器不加 CSP（HMR 需要内联脚本）', async () => {
    const config = await resolveConfig({ root, logLevel: 'silent' }, 'serve', 'development');
    expect(config.plugins.some((p: Plugin) => p.name === 'eve-csp')).toBe(false);
    expect(metaCsp(html)).toBe('');
  });

  it('nginx 响应头与 meta 一致（响应头只多一个 frame-ancestors）', async () => {
    const conf = readFileSync(`${root}nginx-security.conf`, 'utf8');
    const header = /add_header Content-Security-Policy "([^"]+)"/.exec(conf)?.[1] ?? '';
    expect(header.replace('; frame-ancestors \'none\'', '')).toBe(metaCsp(await built()));
    expect(header).toContain("frame-ancestors 'none'");
  });

  it('nginx 的 server、/assets/ 和 /ui-icons/ 都引入了安全响应头', () => {
    const nginx = readFileSync(`${root}nginx.conf`, 'utf8');
    expect(nginx.match(/security-headers\.inc/g)).toHaveLength(3);
  });
});
