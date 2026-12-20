import { existsSync, renameSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import Components from 'unplugin-vue-components/vite';
import { NaiveUiResolver } from 'unplugin-vue-components/resolvers';
import { defineConfig, type Plugin } from 'vite';
import { noticesPlugin } from './scripts/third-party-notices.mjs';

/** 小程序按 index.html 提供首页。 */
const asIndex = (): Plugin => ({
  name: 'capture-as-index',
  closeBundle() {
    const dir = fileURLToPath(new URL('./dist-capture/', import.meta.url));
    if (existsSync(`${dir}capture.html`)) renameSync(`${dir}capture.html`, `${dir}index.html`);
  },
});

const notices = noticesPlugin();

/** 小程序内嵌的采集页（给 Safari 等不能从网站直连小程序的浏览器用）：只含解析、聚合和上传。 */
export default defineConfig({
  base: '/',
  publicDir: false,
  plugins: [vue(), Components({ dirs: [], resolvers: [NaiveUiResolver()] }), asIndex(), notices.main()],
  worker: { plugins: () => [notices.worker()] },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: 'dist-capture',
    emptyOutDir: true,
    rollupOptions: { input: fileURLToPath(new URL('./capture.html', import.meta.url)) },
  },
});
