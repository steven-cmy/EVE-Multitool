/**
 * 开发服务器运行期间保持 public/sde 和生成脚本一致。
 *
 * `predev` 只在启动时检查一次；服务器开着时合并或拉取了新代码，页面会热更新，索引却还是旧的，
 * 列表里就会悄悄缺东西。这里在启动时和生成脚本变化时各检查一次，过期就重新生成，然后刷新页面。
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { generatorFiles, generatorOutdated } from './sdeGenerator.mjs';

const DEBOUNCE_MS = 500;

/** @returns {import('vite').Plugin} */
export function sdeIndexPlugin() {
  return {
    name: 'sde-index-refresh',
    apply: 'serve',
    configureServer(server) {
      // 测试和固定索引（e2e）不刷新
      if (process.env.VITEST || process.env.SDE_INDEX_NO_REFRESH === '1') {
        return;
      }
      const root = server.config.root;
      const dir = path.join(root, 'public', 'sde');
      let running = false;
      let again = false;
      let timer;
      const refresh = () => {
        if (running) {
          again = true;
          return;
        }
        if (!generatorOutdated(dir)) {
          return;
        }
        running = true;
        server.config.logger.info('[sde-index] 生成脚本有更新，正在重新生成 public/sde');
        const child = spawn(process.execPath, [path.join('scripts', 'ensure-sde-index.mjs')], {
          cwd: root,
          stdio: 'inherit',
        });
        const done = (ok) => {
          if (!running) {
            return;
          }
          running = false;
          if (ok && !generatorOutdated(dir)) {
            server.ws.send({ type: 'full-reload' });
          } else {
            server.config.logger.warn('[sde-index] 没有更新成功，联网后运行 npm run sde:index');
          }
          if (again) {
            again = false;
            refresh();
          }
        };
        child.on('error', () => done(false));
        child.on('exit', (code) => done(code === 0));
      };
      const files = new Set(generatorFiles().map((file) => path.normalize(file)));
      server.watcher.add([...files]);
      server.watcher.on('all', (_event, file) => {
        if (files.has(path.resolve(root, file))) {
          clearTimeout(timer);
          timer = setTimeout(refresh, DEBOUNCE_MS);
        }
      });
      refresh();
    },
  };
}
