// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveConfig, type Plugin } from 'vite';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

// web 镜像启动脚本：按环境变量生成 /config.js，并把后端、图标服务的域名补进 CSP。
const root = fileURLToPath(new URL('../../', import.meta.url));
const script = `${root}deploy/web/runtime-config.sh`;
const hasSh = spawnSync('sh', ['-c', 'exit 0']).status === 0;

let builtHtml = '';
beforeAll(async () => {
  const config = await resolveConfig({ root, logLevel: 'silent' }, 'build', 'production');
  const plugin = config.plugins.find((p: Plugin) => p.name === 'eve-csp') as Plugin;
  const hook = plugin.transformIndexHtml as { handler: (html: string) => string };
  builtHtml = hook.handler(readFileSync(`${root}index.html`, 'utf8'));
});

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const sandbox = () => {
  const dir = mkdtempSync(join(tmpdir(), 'eve-web-'));
  dirs.push(dir);
  const web = join(dir, 'html');
  mkdirSync(web);
  writeFileSync(join(web, 'index.html'), builtHtml);
  writeFileSync(join(web, 'config.js'), 'window.__EVE_CONFIG__ = {};\n');
  const inc = join(dir, 'security-headers.inc');
  writeFileSync(inc, readFileSync(`${root}nginx-security.conf`, 'utf8'));
  const og = join(dir, 'og-backend.inc');
  writeFileSync(og, 'set $og_backend "";\n');
  const run = (env: Record<string, string>) =>
    spawnSync('sh', [script], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH ?? '',
        EVE_WEB_ROOT: web,
        EVE_CSP_INC: inc,
        EVE_OG_INC: og,
        EVE_WEB_BACKUP: join(dir, 'backup'),
        ...env,
      },
    });
  const read = (file: 'config' | 'html' | 'inc') =>
    readFileSync(
      file === 'config' ? join(web, 'config.js') : file === 'html' ? join(web, 'index.html') : inc,
      'utf8',
    );
  const config = () => {
    const text = read('config');
    const body = /^window\.__EVE_CONFIG__ = (.*);\n$/.exec(text)?.[1] ?? 'null';
    return JSON.parse(body) as Record<string, string>;
  };
  const ogBackend = () => readFileSync(og, 'utf8');
  return { run, read, config, web, ogBackend };
};

const directive = (text: string, name: string) =>
  new RegExp(`${name} ([^;"]*)`).exec(text)?.[1]?.split(' ') ?? [];

describe('运行时配置的接线', () => {
  it('index.html 加载 /config.js，静态部署带一个空的占位文件', () => {
    expect(readFileSync(`${root}index.html`, 'utf8')).toContain(
      '<script src="/config.js"></script>',
    );
    expect(readFileSync(`${root}public/config.js`, 'utf8')).toContain(
      'window.__EVE_CONFIG__ = {};',
    );
  });

  it('nginx 不缓存 /config.js，Dockerfile 把脚本装进入口目录', () => {
    const nginx = readFileSync(`${root}nginx.conf`, 'utf8');
    const block = /location = \/config\.js \{([^}]*)\}/.exec(nginx)?.[1] ?? '';
    expect(block).toContain('Cache-Control "no-store"');
    const dockerfile = readFileSync(`${root}Dockerfile`, 'utf8');
    expect(dockerfile).toContain('/docker-entrypoint.d/40-runtime-config.sh');
  });
});

describe.skipIf(!hasSh)('web 镜像的运行时配置脚本', { timeout: 30_000 }, () => {
  it('一个变量都没设：什么都不改', () => {
    const box = sandbox();
    const before = { html: box.read('html'), inc: box.read('inc'), config: box.read('config') };
    const result = box.run({});
    expect(result.status).toBe(0);
    expect(box.read('html')).toBe(before.html);
    expect(box.read('inc')).toBe(before.inc);
    expect(box.read('config')).toBe(before.config);
  });

  it('链接预览的后端地址：只把规整的 origin 写进 og-backend.inc', () => {
    const box = sandbox();
    expect(box.ogBackend()).toBe('set $og_backend "";\n');
    expect(box.run({ EVE_BACKEND_BASE: 'https://api.example.org/v1?x=1' }).status).toBe(0);
    expect(box.ogBackend()).toBe('set $og_backend "https://api.example.org";\n');
    const derived = sandbox();
    derived.run({ APP_BASE_DOMAIN: 'example.com' });
    expect(derived.ogBackend()).toBe('set $og_backend "https://api.example.com";\n');
    const off = sandbox();
    off.run({ EVE_BACKEND_BASE: 'none', EVE_SSO_CLIENT_ID: 'abc' });
    expect(off.ogBackend()).toBe('set $og_backend "";\n');
  });

  it('nginx 只给带有效 share 码的 /battle-report 注入 og 标签，index.html 留有占位注释', () => {
    const nginx = readFileSync(`${root}nginx.conf`, 'utf8');
    expect(readFileSync(`${root}index.html`, 'utf8')).toContain('<!--og-meta-->');
    expect(nginx).toContain('"~^[0-9A-Za-z]{10}$" $arg_share;');
    const block = /location = \/battle-report \{([^}]*)\}/.exec(nginx)?.[1] ?? '';
    expect(block).toContain("sub_filter '<!--og-meta-->'");
    expect(nginx).toContain('og:image');
    expect(nginx).toContain('summary_large_image');
  });

  it('设了值：生成 config.js，后端和图标服务的域名补进 CSP', () => {
    const box = sandbox();
    const result = box.run({
      EVE_SSO_CLIENT_ID: 'abc123_X-y',
      EVE_STATUS_URL: 'https://status.example.org/status/x?a=1&b=2',
      EVE_BACKEND_BASE: 'https://api.example.org',
      EVE_ICON_SERVICE_BASE: 'https://api.example.org/v1/icons',
      EVE_ICON_SERVICE_FALLBACK_BASE: 'https://icons.example.org:8443/',
    });
    expect(result.status).toBe(0);
    expect(box.config()).toEqual({
      ssoClientId: 'abc123_X-y',
      statusUrl: 'https://status.example.org/status/x?a=1&b=2',
      backendBase: 'https://api.example.org',
      iconServiceBase: 'https://api.example.org/v1/icons',
      iconServiceFallbackBase: 'https://icons.example.org:8443/',
    });
    for (const text of [box.read('html'), box.read('inc')]) {
      const img = directive(text, 'img-src');
      const connect = directive(text, 'connect-src');
      // 原有的来源都还在，新的只加一次
      expect(img).toEqual(
        expect.arrayContaining(["'self'", 'https://images.evetech.net', 'https://api.itworks.cc']),
      );
      expect(img.filter((item) => item === 'https://api.example.org')).toHaveLength(1);
      expect(img).toContain('https://icons.example.org:8443');
      expect(connect).toEqual(
        expect.arrayContaining(["'self'", 'https://esi.evetech.net', 'https://api.itworks.cc']),
      );
      expect(connect).toContain('https://api.example.org');
      expect(connect).toContain('wss://api.example.org');
      expect(connect).not.toContain('https://icons.example.org:8443');
      expect(text).toContain("script-src 'self' 'wasm-unsafe-eval'");
    }
    // meta 和响应头的差别仍然只有 frame-ancestors
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(
      box.read('html'),
    )?.[1];
    const header = /add_header Content-Security-Policy "([^"]+)"/.exec(box.read('inc'))?.[1];
    expect(header?.replace("; frame-ancestors 'none'", '')).toBe(meta);
  });

  it('只设 client_id：不动 CSP', () => {
    const box = sandbox();
    const before = { html: box.read('html'), inc: box.read('inc') };
    expect(box.run({ EVE_SSO_CLIENT_ID: 'only-id' }).status).toBe(0);
    expect(box.config()).toEqual({ ssoClientId: 'only-id' });
    expect(box.read('html')).toBe(before.html);
    expect(box.read('inc')).toBe(before.inc);
  });

  it('重启容器（再运行一次）不会重复追加；换了值以新的为准', () => {
    const box = sandbox();
    const env = { EVE_BACKEND_BASE: 'https://api.one.example' };
    box.run(env);
    const first = { html: box.read('html'), inc: box.read('inc') };
    box.run(env);
    expect(box.read('html')).toBe(first.html);
    expect(box.read('inc')).toBe(first.inc);
    box.run({ EVE_BACKEND_BASE: 'https://api.two.example' });
    expect(box.read('html')).toContain('https://api.two.example');
    expect(box.read('html')).not.toContain('https://api.one.example');
  });

  it('none 写进配置（关闭），且不改 CSP', () => {
    const box = sandbox();
    const before = box.read('html');
    box.run({ EVE_ICON_SERVICE_BASE: 'NONE', EVE_BACKEND_BASE: 'none' });
    expect(box.config()).toEqual({ iconServiceBase: 'none', backendBase: 'none' });
    expect(box.read('html')).toBe(before);
  });

  it('会注入脚本的值被忽略并提示变量名，不会写进 config.js', () => {
    const box = sandbox();
    const evil = [
      'a"};alert(1);//',
      'https://x.example/"+alert(1)+"',
      'https://x.example/\\',
      'https://x.example/a b',
      'https://x.example/<script>',
      'javascript:alert(1)',
      'https://x.example/ok\nhttps://y.example/evil',
      "https://x.example/'",
      'https://x.example/`',
      'ftp://x.example',
      'https://',
    ];
    for (const value of evil) {
      const box2 = sandbox();
      const result = box2.run({
        EVE_SSO_CLIENT_ID: value,
        EVE_STATUS_URL: value,
        EVE_BACKEND_BASE: value,
        EVE_ICON_SERVICE_BASE: value,
        EVE_ICON_SERVICE_FALLBACK_BASE: value,
      });
      expect(result.status).toBe(0);
      expect(result.stderr).toContain('EVE_STATUS_URL');
      expect(box2.read('config')).toBe('window.__EVE_CONFIG__ = {};\n');
      expect(box2.read('html')).toBe(builtHtml);
    }
    expect(existsSync(box.web)).toBe(true);
  }, 60_000);

  it('只设 APP_BASE_DOMAIN：按约定拼出各服务地址，并补进 CSP', () => {
    const box = sandbox();
    const result = box.run({ APP_BASE_DOMAIN: ' Example.COM ' });
    expect(result.status).toBe(0);
    expect(box.config()).toEqual({
      statusUrl: 'https://status.example.com/status/eve-multitool',
      backendBase: 'https://api.example.com',
      iconServiceBase: 'https://api.example.com/v1/icons',
      iconServiceFallbackBase: 'https://icons.example.com',
    });
    for (const text of [box.read('html'), box.read('inc')]) {
      expect(directive(text, 'connect-src')).toContain('https://api.example.com');
      expect(directive(text, 'img-src')).toEqual(
        expect.arrayContaining(['https://api.example.com', 'https://icons.example.com']),
      );
      expect(directive(text, 'connect-src')).not.toContain('https://icons.example.com');
      expect(text).not.toContain('status.example.com');
    }
  });

  it('单独的变量覆盖 APP_BASE_DOMAIN 拼出的值，none 仍表示关闭', () => {
    const box = sandbox();
    box.run({
      APP_BASE_DOMAIN: 'example.com',
      EVE_BACKEND_BASE: 'https://backend.example.org',
      EVE_STATUS_URL: 'none',
      EVE_ICON_SERVICE_FALLBACK_BASE: 'none',
    });
    expect(box.config()).toEqual({
      statusUrl: 'none',
      backendBase: 'https://backend.example.org',
      iconServiceBase: 'https://api.example.com/v1/icons',
      iconServiceFallbackBase: 'none',
    });
    expect(directive(box.read('html'), 'connect-src')).toContain('https://backend.example.org');
    expect(directive(box.read('html'), 'connect-src')).not.toContain('https://api.example.com');
  });

  it('APP_BASE_DOMAIN 不影响 client_id；非法的值被忽略并只提示变量名', () => {
    const bad = [
      'https://example.com',
      'example.com/path',
      'example',
      'exa mple.com',
      'a".com',
      'example.com:8443',
      '-bad.example.com',
      'x.example.com\nevil.com',
      'a..b.com',
    ];
    for (const value of bad) {
      const box = sandbox();
      const result = box.run({ APP_BASE_DOMAIN: value, EVE_SSO_CLIENT_ID: 'id1' });
      expect(result.status).toBe(0);
      expect(result.stderr).toContain('APP_BASE_DOMAIN');
      expect(result.stderr).not.toContain('evil.com');
      expect(box.config()).toEqual({ ssoClientId: 'id1' });
      expect(box.read('html')).toBe(builtHtml);
    }
  }, 60_000);

  it('3D 预览只认 none，别的值忽略并提示', () => {
    const box = sandbox();
    box.run({ EVE_MODEL_PREVIEW: ' None ' });
    expect(box.config()).toEqual({ modelPreview: 'none' });
    const other = sandbox().run({ EVE_MODEL_PREVIEW: 'on' });
    expect(other.stderr).toContain('EVE_MODEL_PREVIEW');
  });

  it('首尾空白会被去掉', () => {
    const box = sandbox();
    box.run({ EVE_SSO_CLIENT_ID: '  spaced-id  ', EVE_STATUS_URL: ' https://s.example.org ' });
    expect(box.config()).toEqual({ ssoClientId: 'spaced-id', statusUrl: 'https://s.example.org' });
  });
});
