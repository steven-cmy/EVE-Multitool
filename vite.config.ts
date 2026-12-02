import { fileURLToPath, URL } from 'node:url';

import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import vueJsx from '@vitejs/plugin-vue-jsx';
import vueDevTools from 'vite-plugin-vue-devtools';
import AutoImport from 'unplugin-auto-import/vite';
import { NaiveUiResolver } from 'unplugin-vue-components/resolvers';
import Components from 'unplugin-vue-components/vite';
/**
 * 内容安全策略（防泄漏措施 2）：只允许自己的脚本，禁止内联脚本和第三方脚本；
 * 网络只放行 ESI / SSO / SDE，图片只放行 EVE 官方图片域名。
 * GitHub Pages 不能设响应头，所以构建时写进 index.html 的 meta；Docker/nginx 另有一份同内容的响应头
 * （nginx-security.conf，测试会校验两份一致）。开发服务器不加（HMR 需要内联脚本和 WebSocket）。
 * `style-src 'unsafe-inline'`：Naive UI 运行时会注入 <style>，样式注入的风险远小于脚本。
 * 注意：meta 里不能用 frame-ancestors，这一条只在 nginx 响应头里。
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://images.evetech.net https://web.ccpgamescdn.com",
  "font-src 'self' data:",
  "connect-src 'self' https://esi.evetech.net https://login.eveonline.com https://sde.evetech.net",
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

// import { visualizer } from 'rollup-plugin-visualizer'

// https://vite.dev/config/
export default defineConfig({
  // 必须是绝对路径：history 路由下，相对 base 会让 /group/39 这类深链接把 assets/ 和 sde/*.json
  // 解析到 /group/ 下面，拿到 SPA 回退的 HTML。子路径部署用 --base=/子路径/ 覆盖。
  base: '/',
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
  },
  plugins: [
    vue(),
    vueJsx(),
    vueDevTools(),
    cspPlugin(),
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
      resolvers: [NaiveUiResolver()],
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
