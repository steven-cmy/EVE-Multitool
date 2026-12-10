# NAS 部署（Unraid + Cloudflare Tunnel）

1. 在 Unraid 的 Compose Manager 里新建堆栈，粘贴 `docker-compose.yml`，把 `.env.example` 复制成 `.env` 并填写。
2. `SERVER_TAG` 取 GitHub Actions「Server image」工作流推送的 `mb-<提交短号>`；回滚就是改回上一个 tag。
3. 在 Cloudflare Zero Trust 里建一个 Tunnel，把 `api.itworks.cc` 指到 `http://server:8080`，把令牌填进 `TUNNEL_TOKEN`。
4. 验证：`https://api.itworks.cc/healthz` 返回 `ok`，`https://api.itworks.cc/v1/meta` 返回版本信息。
5. 停掉后端不影响前端：前端探测不到后端时自动退回直连。

数据目录 `/mnt/cache/appdata/eve-multitool/data` 要先建好。`litestream` 在数据库出现（P2）后才启用。
