// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveConfig, type Plugin } from 'vite';
import { describe, expect, it } from 'vitest';
import { ZKILL_BASE } from '@/core/capabilities/kills/zkill';
import { SDE_BASE } from '@/core/sde/client';
import { EVEWHO_BASE } from '@/modules/intel/domain/api';
import { EVEREF_STRUCTURES } from '@/modules/map/domain/structures';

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
    // 配装引擎要编译 wasm，缺了 'wasm-unsafe-eval' 会报 instantiateStreaming blocked by CSP；绝不能放开 eval
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-(eval|inline)'/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self' https://esi.evetech.net https://login.eveonline.com");
  });

  it('页面直连的地址都在 connect-src 里，后端同时放行 https 和 wss', async () => {
    const connect = /connect-src ([^;]+)/.exec(metaCsp(await built()))?.[1]?.split(' ') ?? [];
    for (const base of [ZKILL_BASE, SDE_BASE, EVEWHO_BASE, EVEREF_STRUCTURES])
      expect(connect).toContain(new URL(base).origin);
    const backend = /^VITE_BACKEND_BASE=(\S+)/m.exec(
      readFileSync(`${root}.env.production`, 'utf8'),
    )?.[1];
    const origin = new URL(backend!).origin;
    expect(connect).toContain(origin);
    // https 来源不包含 wss：漏了它团队房间的 WebSocket 会被拦
    expect(connect).toContain(origin.replace(/^http/, 'ws'));
  });

  it('开发服务器不加 CSP（HMR 需要内联脚本）', async () => {
    const config = await resolveConfig({ root, logLevel: 'silent' }, 'serve', 'development');
    expect(config.plugins.some((p: Plugin) => p.name === 'eve-csp')).toBe(false);
    expect(metaCsp(html)).toBe('');
  });

  it('nginx 响应头与 meta 一致（响应头只多一个 frame-ancestors）', async () => {
    const conf = readFileSync(`${root}nginx-security.conf`, 'utf8');
    const header = /add_header Content-Security-Policy "([^"]+)"/.exec(conf)?.[1] ?? '';
    expect(header.replace("; frame-ancestors 'none'", '')).toBe(metaCsp(await built()));
    expect(header).toContain("frame-ancestors 'none'");
  });

  it('nginx 的 server 和每个自带 add_header 的 location 都引入了安全响应头', () => {
    const nginx = readFileSync(`${root}nginx.conf`, 'utf8');
    const include = /include \/etc\/nginx\/conf\.d\/security-headers\.inc;/;
    // server 层（第一个 location 之前）
    expect(include.test(nginx.slice(0, nginx.indexOf('location')))).toBe(true);
    // location 里只要有自己的 add_header，就不会继承 server 层的，必须再 include 一次
    const blocks = [...nginx.matchAll(/location\s+[^{]+\{([^}]*)\}/g)].map(
      (match) => match[1] ?? '',
    );
    const own = blocks.filter((body) => body.includes('add_header'));
    expect(own.length).toBeGreaterThanOrEqual(3);
    for (const body of own) expect(include.test(body)).toBe(true);
    // 用 expires 的 location 会生成 Cache-Control 头，同样需要
    for (const body of blocks.filter((item) => item.includes('expires')))
      expect(include.test(body)).toBe(true);
  });
});
