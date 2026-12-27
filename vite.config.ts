import { fileURLToPath, URL } from 'node:url';
import path from 'node:path';

import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import vueJsx from '@vitejs/plugin-vue-jsx';
import vueDevTools from 'vite-plugin-vue-devtools';
import AutoImport from 'unplugin-auto-import/vite';
import { NaiveUiResolver } from 'unplugin-vue-components/resolvers';
import Components from 'unplugin-vue-components/vite';
import { noticesPlugin } from './scripts/third-party-notices.mjs';
import { modelPreviewGuard, modelPreviewPlugin } from './scripts/model-preview/plugin.mjs';
import { sdeIndexPlugin } from './scripts/sde-index-plugin.mjs';
/**
 * 内容安全策略（防泄漏措施 2）：只允许自己的脚本，禁止内联脚本和第三方脚本；
 * 网络只放行 ESI / SSO / SDE / zKillboard / EveWho 和后端（团队房间用 WebSocket，https 来源不包含 wss，要单独列），图片只放行 EVE 官方图片域名。
 * GitHub Pages 不能设响应头，所以构建时写进 index.html 的 meta；Docker/nginx 另有一份同内容的响应头
 * （nginx-security.conf，测试会校验两份一致）。开发服务器不加（HMR 需要内联脚本和 WebSocket）。
 * `style-src 'unsafe-inline'`：Naive UI 运行时会注入 <style>，样式注入的风险远小于脚本。
 * script-src 的 'wasm-unsafe-eval'：配装引擎（wasm）要编译 WebAssembly，没有它浏览器会拒绝；它只放行 wasm，不放行 eval。
 * 注意：meta 里不能用 frame-ancestors，这一条只在 nginx 响应头里。
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://images.evetech.net https://web.ccpgamescdn.com https://icons.itworks.cc https://api.itworks.cc",
  "font-src 'self' data:",
  "connect-src 'self' https://esi.evetech.net https://login.eveonline.com https://sde.evetech.net https://zkillboard.com https://evewho.com https://data.everef.net https://api.itworks.cc wss://api.itworks.cc ws://127.0.0.1:* ws://localhost:*",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const cspPlugin = (): Plugin => ({
  name: 'eve-csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) =>
      html.replace(
        '<meta charset="UTF-8">',
        `<meta charset="UTF-8">\n    <meta http-equiv="Content-Security-Policy" content="${CSP}">`,
      ),
  },
});

// 装配数据由 scripts/copy-esf-data.mjs 直接复制进产物，打包器看不到，单独列出
const notices = noticesPlugin({ extraPackages: ['@eveshipfit/sde'] });

const ROOT = fileURLToPath(new URL('.', import.meta.url));

/**
 * 并行开发留下的临时文件（与 .gitignore 对应）：工作树目录、构建临时目录、截图目录、
 * 根目录的图片/压缩包、抓包文件。按相对项目根目录判断，这样项目自己位于 .wt-* 目录里时不会被误伤。
 */
const isTempFile = (file: string): boolean => {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (rel.startsWith('..')) {
    return false;
  }
  return (
    /^\.wt-[^/]*(\/|$)/.test(rel) ||
    /^(\.tmp-build|shots)(\/|$)/.test(rel) ||
    /^[^/]+\.(png|jpe?g|zip)$/i.test(rel) ||
    /\.har$/i.test(rel)
  );
};

/**
 * 显示用的版本号。开发版预览（pages-develop.yml）用 APP_VERSION_SUFFIX 加构建后缀，如 1.18.0+dev.8c48639；
 * 正式镜像不设，保持 package.json 的版本。它也用在 ESI 的 User-Agent 里：RFC 9110 的 token 允许 `+`。
 */
const APP_VERSION =
  (process.env.npm_package_version ?? '0.0.0') +
  (process.env.APP_VERSION_SUFFIX ? `+${process.env.APP_VERSION_SUFFIX}` : '');

// import { visualizer } from 'rollup-plugin-visualizer'

// https://vite.dev/config/
export default defineConfig({
  // 必须是绝对路径：history 路由下，相对 base 会让 /group/39 这类深链接把 assets/ 和 sde/*.json
  // 解析到 /group/ 下面，拿到 SPA 回退的 HTML。子路径部署用 --base=/子路径/ 覆盖。
  base: '/',
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [
    vue(),
    vueJsx(),
    vueDevTools(),
    cspPlugin(),
    notices.main(),
    sdeIndexPlugin(),
    modelPreviewPlugin(),
    modelPreviewGuard(),
    // visualizer({ open: true }),
    AutoImport({
      imports: [
        'vue',
        {
          'naive-ui': ['useDialog', 'useMessage', 'useNotification', 'useLoadingBar'],
        },
      ],
    }),
    Components({
      // 本项目的组件都显式 import，不靠目录自动注册
      dirs: [],
      resolvers: [NaiveUiResolver()],
    }),
  ],
  worker: { plugins: () => [notices.worker()] },
  // 依赖预构建只从 index.html 扫描，避免扫进 .wt-* 里的源码
  optimizeDeps: { entries: ['index.html'] },
  server: { watch: { ignored: isTempFile } },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
