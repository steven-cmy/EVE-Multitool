# 自托管部署（Docker Compose + Cloudflare Tunnel）

任何能运行 Docker Compose 的机器都可以用（Linux 服务器、NAS 等）。文中的 Env File 指 compose 文件旁边的 `.env`；Compose Pull 和 Compose Up 分别是在这个目录里运行 `docker compose pull` 和 `docker compose up -d`，用 Unraid 的话是 Compose Manager 里的同名按钮。

1. 把 `docker-compose.yml` 和 `.env.example` 放到同一个目录，把 `.env.example` 复制成 `.env` 并填写。用 Unraid 的话，在 Compose Manager 里新建堆栈，粘贴 `docker-compose.yml`，把 `.env.example` 的内容填进 Env File。
2. 镜像标签 `SERVER_TAG` 默认是 `latest`，不用填：正式发布（合并到 master）时 GitHub Actions 的「Server image」工作流会推送 `X.Y.Z`、`X.Y` 和 `latest`（后端和 kuma-provision 同步），版本号取自 package.json；集成分支只推 `mb-<提交短号>`，不动 `latest`。用 `latest` 时 Compose 不会自己拉新镜像：先 Compose Pull，再 Compose Up 才会更新。想固定版本或回滚，在 Env File 里写 `SERVER_TAG=<版本号>`（例如 `1.0.0`）再 Pull 和 Up，改回上一个版本号就是回滚。
3. 在 Cloudflare Zero Trust 里建一个 Tunnel，把 `api.itworks.cc` 指到 `http://server:8080`，把令牌填进 `TUNNEL_TOKEN`。
4. 前端（正式站）：compose 里的 `web` 服务就是前端镜像（`ghcr.io/steven-cmy/eve-multitool-web`，标签规则和后端一致，同一个 `SERVER_TAG`），不映射宿主机端口。在 Cloudflare Zero Trust 的同一个隧道里再加一条公共主机名：`<前端域名>` → `http://web:80`。上线后到 EVE 开发者后台，给正式的 client_id 登记回调地址 `https://<前端域名>/sso/callback`。前端的运行时配置写在 Env File 里（容器启动时生成 `/config.js`，不用重建镜像）：`EVE_SSO_CLIENT_ID` 填正式站的 client_id（公开值），`EVE_STATUS_URL` 填页脚的状态页链接；都不填就用镜像里构建时的默认值（`.env.production` 里 Pages 开发版预览站的 client_id；状态页链接镜像里不带，不设就不显示）。最省事的写法是只填一行 `APP_BASE_DOMAIN=<基础域名>`（如 `example.com`）：后端、图标服务、状态页地址按 `api.`、`icons.`、`status.` 前缀自动拼出并放行 CSP（SSO 回调仍按访问域名生成）；也可以用单独的变量（`EVE_BACKEND_BASE` 等，见 `.env.example`）覆盖其中任何一项，填 `none` 关闭，优先级：单独变量 > `APP_BASE_DOMAIN` > 构建时默认值。非法的域名会被忽略并在容器日志里提示变量名。改了变量后 Compose Up 重建 web 容器即可生效。
5. 验证：`https://api.itworks.cc/healthz` 返回 `ok`，`https://api.itworks.cc/v1/meta` 返回版本信息。
6. 停掉后端不影响前端：前端探测不到后端时自动退回直连。

数据目录（Env File 里的 `DATA_PATH`，必填）要先建好，并归容器用户所有（默认 99:100，即 Unraid 的 nobody:users）：`chown -R 99:100 <DATA_PATH>`。击杀模块（`MODULES=market,kills`）把 SQLite 库 `kills.db` 放在这里。备份用的 `litestream` 默认不启动（`--profile backup` 才会起），上线无误后再开，库路径是 `kills.db`。

## SDE 索引（前端数据）

前端用到 67 个由 SDE 和游戏客户端派生的索引文件（物品搜索、星系、星门、配装、关系标记、工具清单、副本地图等）。正式站不再靠每天重建前端镜像来更新它们：`sde-index` 容器在冷启动和每天 `DAILY_CHECK_TIME`（和后端同一个变量，旧名 `ICONS_CHECK_TIME` 也认，默认 11:15 UTC）问一次 `sde.evetech.net` 的最新 release，变了才生成；升级镜像后如果生成脚本变了，冷启动时也会自动重新生成，不用手动处理。CCP 几点发新 SDE 没有承诺，所以到点时 release 没变的话，每 30 分钟再查一次，最多查 3 小时，然后等第二天。

- 生成：只访问 `sde.evetech.net`（每次 40 个左右的 GET），不调用 ESI，所以不占后端 ESI 的限流额度。
- 数据卷（Env File 里的 `SDE_DATA_PATH`，必填，要归 `PUID:PGID` 所有）：`releases/<release>-<时间戳>/sde/*.json`，加一个相对符号链接 `current`。先写到临时目录，66 个文件都在、能解析、release 一致，才把 `current` 原子地切过去；失败就删掉这次的目录，`current` 不动，30 分钟后重试，最多 3 次，然后等第二天。只留当前和上一份。
- 地标位置、小行星带矿石和副本的房间来自游戏客户端，生成时还要能访问 `binaries.eveonline.com` 和 `resources.eveonline.com`（最多约 35 MB）。取不到或格式变了不影响其他文件：矿石和副本沿用上一份，没有上一份时页面提示加载失败，每次检查时再试；地标按附近的星系推算
- `web` 容器只读挂载同一个卷，`/sde/` 先读卷里的文件，没有的退回镜像里构建时生成的那份；`/sde/status.json` 能直接看到 release、生成时间、上次成功检查时间和上次错误。
- 健康检查和监控：上次成功检查超过 36 小时判不健康（release 没变也算一次成功检查，所以不按生成时间判）。Uptime Kuma 里有对应的监控「EVE 前端 · SDE 索引在检查」。
- 系内地图和副本地图的模型：每次检查完 SDE，`sde-index` 接着看游戏客户端有没有更新，更新过才把星门、空间站、小行星和副本里的摆放物重新打包到 `<SDE_DATA_PATH>/models/`，`web` 从 `/map-models/` 提供。
  - 第一次要从 `resources.eveonline.com` 下载约 900 MB（放在容器的临时目录，用完就删），本机实测处理约 8 分钟，另加下载的时间；以后只下载改过的。成品约 475 MB，更新时新旧两份的文件会同时留着，要多留一些空间。
  - 解码最大的模型时最多用到 2.6 GB 内存，所以 `mem_limit` 是 3g；这是上限，不是一直占着。日志最后一行写着有几种外观因为太大没打包（`looks too big`），应该是 1：有一面旗帜客户端没有写模型。
  - 失败只写日志（`docker logs eve-multitool-sde-index-1`，看 `[map-models]` 和 `map models failed`），原来的那份照用，不影响索引和健康检查，第二天再试。还没有成品时地图用原来的做法，功能不受影响。
  - 要重来：删掉 `<SDE_DATA_PATH>/models/`，重启 `sde-index` 容器。
- 配装数据（`/esf/`）不在这里：它跟着 npm 包 `@eveshipfit/sde` 走，升级包后仍要重建前端镜像。
- GitHub Pages（`develop` 的开发版预览）由 `pages-develop.yml` 在每次推送和每天 12:30 UTC 构建时生成，不受影响。

## 日志与健康检查

- 后端日志每行一条 JSON（`LOG_FORMAT=json`），包含启动信息、每个请求的方法、路径、状态码和耗时；不记录查询串、请求头和任何令牌。本地调试可设 `LOG_FORMAT=pretty`。
- 级别用 `LOG_LEVEL`（error、warn、info、debug、trace，默认 info）；`RUST_LOG` 可以按模块覆盖，例如 `info,request=debug`。
- 查看：`docker logs -f eve-multitool-server-1`，或 Unraid 的 Docker 页点容器的 Logs。日志文件每个容器最多 5 个，每个 10 MB。
- 主要容器都有 healthcheck：server 用 `eve-server --healthcheck`，cloudflared 用 `cloudflared tunnel ready`。`docker ps` 的 STATUS 列能看到 `(healthy)`。

## 运维接口（只读）

在 Env File 里设置 `ADMIN_TOKEN`（至少 24 位随机字符，例如在 PowerShell 运行 `[guid]::NewGuid().ToString("N")` 两次拼起来），重启后用法如下。

运维接口单独监听容器内的 8081 端口（`ADMIN_LISTEN`），映射到宿主机的 18081（避开常见冲突，可用 `ADMIN_HOST_IP`、`ADMIN_PORT` 改），**不经过 Cloudflare Tunnel**：公网的 `api.itworks.cc/v1/admin/*` 一律 404。只在内网或 Uptime Kuma 里访问：

```powershell
curl.exe -H "Authorization: Bearer 你的令牌" http://<服务器内网地址>:18081/v1/admin/status
curl.exe -H "Authorization: Bearer 你的令牌" "http://<服务器内网地址>:18081/v1/admin/logs?level=warn&limit=100"
```

不要在 Tunnel 的公共主机名里加指向 8081 的规则。

- 令牌只能放在 `Authorization` 头里，放进网址不生效；不设置则接口根本不存在。
- `logs` 支持 `level`、`q`（关键字）、`since_s`（最近 N 秒）、`limit`（最多 1000）；内存里只保留最近 5000 条，重启清空。
- 每分钟最多 60 次请求，超过返回 429。

## 监控（Uptime Kuma）

compose 里带了一个 Uptime Kuma 容器，和后端在同一个网络里，网页看板在 `http://<服务器内网地址>:13001`（不经过 Tunnel，公网访问不到）。数据存在 Env File 里 `KUMA_DATA_PATH` 指定的目录，先建好它。

监控由 compose 里的常驻小容器 `kuma-provision` 自动配置（它不退出，因为 `compose up --wait` 遇到退出的服务会判定整个栈失败）：启动时和之后每小时，它把镜像里的 `deploy/docker/kuma-provision/monitors.json` 应用到 Kuma，缺的创建、内容变了的更新、你手动加的不动，也不会删除任何东西。首次启动还会用 Env File 里的 `KUMA_ADMIN_USER`、`KUMA_ADMIN_PASSWORD` 创建管理员账号。全新安装不需要手动做任何事：compose 里 Kuma 的启动命令在数据目录还没有 `db-config.json` 时先写一个 SQLite 的，Kuma 就不会停在“选数据库”向导上，账号和监控都由 `kuma-provision` 建好。已有数据的目录（含内置 MariaDB）原样保留。**不要给 Kuma 设置 `UPTIME_KUMA_DB_TYPE`**：它会覆盖并改写数据目录里的 `db-config.json`，已有数据的 Kuma 会因此读到一个空库。

**首次需要做的**
1. Env File 里填 `KUMA_ADMIN_USER`、`KUMA_ADMIN_PASSWORD`（已有账号就填同一个，账号不要开两步验证）、`PUBLIC_URL`（后端对外域名；不填则取 `https://api.<APP_BASE_DOMAIN>`，和 web 用同一个变量，非法域名会被忽略并只在日志里提示变量名）、`ADMIN_TOKEN`，Compose Up。
2. 打开看板 → 设置 → 通知：加你用的渠道（Telegram、Discord、邮件等），勾选“默认启用”。下次 Compose Up 会把默认渠道挂到所有受管监控上（已有的挂载不会被移除）。这是唯一需要手动的设置。
3. 可选：打开 compose 里 `docker.sock` 那一行，再手动加一条“Docker 容器”检查，容器停止时立刻告警（有安全代价，注释里写了）。

**新增或修改监控**：只改 `deploy/docker/kuma-provision/monitors.json`。`${VAR}` 从容器环境变量取值（没设置的变量会让该监控被跳过并在日志里提示）；监控按名字匹配，改名会建一条新的。随版本发布后，Pull 新镜像（固定了版本的改 `SERVER_TAG`）并 Compose Up 即生效。`ADMIN_TOKEN` 换了之后重新 Compose Up，请求头会自动更新。日志在 `kuma-provision` 容器里；失败会每 5 分钟重试，Kuma 数据被清空时下一轮会自动重建。

四条受管监控（间隔 60 秒，重试 2 次）：公网可访问（经 Cloudflare 的 `/healthz`）、击杀在增长（15 分钟内有新击杀）、五个星域已加载、重启告警（启动 5 分钟内为红色）。

## 公开状态页

`monitors.json` 的 `statusPages` 声明了公开状态页 `/status/eve-multitool`，只含“公网可访问”和“击杀在增长”，不显示监控地址，内容每次部署按配置重写。

Kuma 本身是管理后台，**不能整个暴露**。在 Cloudflare Zero Trust → Tunnels → 你的 Tunnel → Public Hostname 里，为一个新的子域名（例如 `status.example.com`）添加指向 `http://uptime-kuma:3001` 的规则，并在 Path 里填：

```
^/(status/|api/status-page/|assets/|upload/|icon\.svg$|favicon\.ico$)
```

不匹配的路径（登录页、`/dashboard`、socket.io）落到兜底的 404。部署后用无痕窗口确认：`https://status.example.com/status/eve-multitool` 能打开，`https://status.example.com/dashboard` 打不开。前端页脚链接：在 Env File 里设 `EVE_STATUS_URL`（上面的完整地址），重建 web 容器后生效；不设置则不显示，填 `none` 也是不显示。

**GitHub 上要配什么**：镜像构建、自托管部署、后端、helper 都不读任何仓库变量或 secret（镜像推送只用工作流自带的 `GITHUB_TOKEN`），所有配置放在部署机器的 Env File 里。只有 GitHub Pages 预览站用到仓库变量（Settings → Secrets and variables → Actions → Variables）：

| 变量 | 用途 | 必填 |
| --- | --- | --- |
| `VITE_STATUS_URL` | Pages 站页脚的状态页链接，不设则不显示 | 否 |

Pages 的其余配置（client_id、后端和图标服务地址）用仓库里 `.env.production` 的公开默认值。

**更新 Compose File**：把 compose 文件换成仓库里最新的 `deploy/docker/docker-compose.yml`（用 Unraid 的话，在 Docker → Compose 里点这个栈的“编辑栈”替换；Env File 不用动，可按 `.env.example` 追加 `ADMIN_HOST_IP`、`KUMA_HOST_IP` 等可选项），然后 Compose Up。第一次先建好 `KUMA_DATA_PATH` 指向的目录，并在 Env File 里加上 `DATA_PATH` 和 `KUMA_DATA_PATH`（没有它们 compose 会报错）。

## 备份与恢复演练

击杀库 `kills.db` 和分享快照 `share.db`（都是 WAL 模式）由 `litestream` 容器持续复制到 R2，`sde.db` 是可重建的缓存，不备份；`market-universe-history.db`（全宇宙市场历史，约 150 MB，首次启动后在后台用一个多小时从 EVE Ref 回填一年）同样可以重建，也不备份。`share.db` 丢了，已经发出去的分享链接就全部打不开；没启用 `share` 模块时没有这个文件，`litestream` 会跳过它。`warzone.db`（星图的主权变更和近 24 小时 NPC 被毁记录，很小）不备份，丢了会从那时起重新记录。

**开启**：在 R2 里建一个专用的桶和只对该桶有“读写对象”权限的 API 令牌，Env File 填 `R2_BUCKET`、`R2_ENDPOINT`（`https://<账号 ID>.r2.cloudflarestorage.com`）、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`，然后：

```
docker compose --profile backup up -d
```

容器日志里能看到 `replicating to`，桶里出现 `kills.db/`（启用了 `share` 时还有 `share.db/`）前缀即成功。同步间隔由 Env File 的 `LITESTREAM_SYNC_INTERVAL` 决定，默认 10 秒（Litestream 自带默认是 1 秒）：R2 的写操作按次收费，间隔越短越贵，服务器出事故时最多丢这么久的数据，个人用 10 到 60 秒都合理。每天快照一次，保留 24 小时的快照和 WAL（R2 上可再配生命周期规则）。

**恢复演练**（不碰线上数据，建议开启后做一次，之后定期做）：先建一个空目录（不要用 `DATA_PATH`）并 `chown 99:100`，再用一次性容器把 R2 里的库恢复进去（把 `<RESTORE_PATH>` 和 `<R2_*>` 换成 Env File 里的值）：

```
docker run --rm --user 99:100 -v <RESTORE_PATH>:/restore -e LITESTREAM_ACCESS_KEY_ID=<R2_ACCESS_KEY_ID> -e LITESTREAM_SECRET_ACCESS_KEY=<R2_SECRET_ACCESS_KEY> --entrypoint sh litestream/litestream:0.3.13 -c 'printf "dbs:\n  - path: /restore/kills.db\n    replicas:\n      - type: s3\n        bucket: <R2_BUCKET>\n        path: kills.db\n        endpoint: <R2_ENDPOINT>\n        region: auto\n        sign-payload: true\n" > /tmp/l.yml && litestream restore -config /tmp/l.yml /restore/kills.db && ls -l /restore'
```

恢复完成后核对（确认总数和最新击杀时间和线上接近）：

```
docker run --rm --user 99:100 -v <RESTORE_PATH>:/r keinos/sqlite3 sqlite3 /r/kills.db "pragma integrity_check; select count(*), max(kill_id), datetime(max(ts),'unixepoch') from kills_kill;"
```

`share.db` 用同样的命令恢复：把命令里的 `kills.db` 都换成 `share.db`；核对时查询换成 `select count(*) from share_snapshot;`。

演练后清空目录：`rm -f <RESTORE_PATH>/kills.db* <RESTORE_PATH>/share.db*`。恢复出的库和线上一样大（实测约 363 MB，会随击杀增长），不要长期留着。

真要恢复线上时：停掉 `server` 和 `litestream`，清空 `DATA_PATH` 里的 `kills.db*`，把恢复出来的 `kills.db` 放回去并改回 `PUID:PGID` 所有者，再启动。`share.db` 同理。

## 数据来源

- 击杀实时流：zKillboard R2Z2（<https://zkillboard.com/api/docs/>），低频访问，被限流时按提示退避。
- 每日维护统一在 `DAILY_CHECK_TIME`（UTC，默认 11:15）进行：图标版本检查、击杀记录清理（超过 `KILLS_RETENTION_DAYS` 的删掉）、EVE Ref 历史回填；每项启动时先跑一次，之后每天一次，互不阻塞。回填遇到昨天的归档还没发布时每小时再看一次，最多 6 次，用完就等第二天。`/v1/admin/status` 的 `daily` 段显示统一时间、每项任务的上次结果和下次时间。市场采集、实时击杀采集、名称刷新等仍按各自的节奏持续运行，不在这个时间点上。
- 击杀历史回填：[EVE Ref](https://everef.net) 的每日击杀归档（<https://data.everef.net/killmails/>），内容是 ESI 的原始击杀邮件，没有 zKill 的 ISK 和点数。后端一次下载一个文件、文件之间留间隔、按文件大小判断是否变过。
- 星图的 24 小时 / 7 天击杀着色用 `GET /v1/kills/heat?hours=1..168`（默认 24）：按星系汇总击杀数、只被 NPC 打掉的数量、逃生舱数量和损失价值，只列有击杀的星系，缓存 60 秒，只读库。价值和 NPC 标记来自 zKill，还没补到的击杀按 0 / 非 NPC 计。
- zKill 独有数据（点数、ISK 价值、NPC/Solo/Awox 标记）按需懒取：只有用户打开某场战斗时，前端才把缺这些字段的击杀登记给后端，后端用文档里的 `GET /api/killID/{id}/` 逐封取、存库，已有的不重取。单线程、约每秒一次，带描述性 User-Agent 和 gzip；429 按 Retry-After 等、403 停一小时（等待时间存库，重启后接着等），5xx 退避；zKill 暂时没有的（还太新或没收录）隔几小时再试。采集和回填从不请求这个接口，浏览器也不直接访问 zKill。排队数在 `/v1/kills/status` 的 `zkbQueue`。
- 击杀里出现的角色、军团、联盟名称：入库（实时和回填一样）时只登记 id，后台任务把没有名称的 id 攒成批，用 ESI 的 `POST /universe/names/`（一次最多 1000 个）异步补全，走和其他 ESI 调用共用的限流闸门（420/429 冷却、错误预算、`Retry-After`）；有积压时两批隔几秒，没有时每分钟看一次。ESI 认不出的 id 按 6 小时起翻倍退避（最长 30 天）重试；名称 30 天后过期，有空闲时才慢慢重新取（改名会跟上），取不到就保留旧名称；名称表不随击杀保留期清理，永久累积（击杀被清掉后名称仍保留，供搜索候选用）。升级时库里已有击杀的 id 一次性登记，按各自出现的击杀数从高到低慢速补齐（每批 500 个、两批隔 30 秒，优先级低于新入库的 id，进度在库里，重启后接着补）。已登记数、待补数、其中等慢速补齐的数量在 `/v1/kills/status` 的 `names`、`namesPending`、`namesBacklog`；`POST /v1/kills/names` 批量查已知名称，`GET /v1/kills/names/search?q=` 按名称前缀给候选（只在已见实体里找，ESI 没有公开的名称搜索）。名称表约占库的 1% 以下（每万个实体约 0.6 MB）。
- 角色情报的后端接口跟击杀模块一起启用，挂在 `/v1/intel/`，数据存同一个库。`GET /v1/intel/alliance/{id}/changes` 给出联盟最近加入和离开的军团：打开过的联盟每天存一份军团名单，军团的联盟记录在后台顺序从 ESI 取并长期缓存（只有名单显示它换了联盟才重取），走同一个限流闸门。第一次打开大联盟要补几百个军团，补完前返回里的 `pending` 大于 0。

## 图标（`MODULES` 里加 `icons`）

服务端自己下载并生成图标，不依赖 CI，也不预先生成：冷启动和每天 `DAILY_CHECK_TIME`（UTC，默认 11:15，在每日停机维护之后；旧名 `ICONS_CHECK_TIME` 仍有效）比较 CCP 客户端版本，有新版本才跑生成器（TurtleTools 图标生成器，源码在 `server/vendor/turtletools`，已编进镜像）。首次约下载 440 MB（只取图标相关文件和静态数据表）、需要几分钟到十几分钟，之后只补变了的文件。结果存在数据目录的 `icons/`（按内容哈希命名，只增不删，约 350 MB），`icons/work/cache` 是下载缓存（约 440 MB）。运维接口 `/v1/admin/status` 里的 `icons` 能看到当前版本和进度。

**公开成独立的图标服务**：后端始终在 `/v1/icons/` 下提供图标；另外，请求的 `Host` 等于图标主机名时，同一套接口按根路径提供（`/{typeID}_{size}.png`、`/{风格}/…`、`/types/…`、`/badges.json`、`/build.json`、`/badges/{old|new}/{名称}.png`），根路径 `/` 和 `/openapi.json` 返回 OpenAPI 3 的接口描述（用法、角标服务、CCP 图片的版权说明）。这个主机上只有图标，其他接口都是 404。图标主机名默认是 `icons.<APP_BASE_DOMAIN>`（和 web、监控共用同一个变量），也可以用 `ICONS_HOST` 直接指定，填 `none` 关闭；非法值会被忽略并在日志里只提示变量名。要让 Cloudflare 把这个主机名转进来，隧道的公共主机名要指到后端（`http://server:8080`）且保留原始 `Host`（默认就保留，不要改“HTTP 主机标头”）。图标响应对任何来源放行（`Access-Control-Allow-Origin: *`，不受 `CORS_ORIGINS` 限制），图片带 `Cache-Control: public, max-age=86400, stale-while-revalidate=2592000`，找不到的带 5 分钟短缓存；游戏更新后图标变了，缓存会在一天左右自己更新，想立刻生效可以在 Cloudflare 里清一次这个主机的缓存。尺寸支持 32、64、128、256、512、1024（图标是 64 像素，游戏客户端里有更大原图的物品在大于 64 的尺寸用原图，其余是重采样；旧 Worker 因 CPU 限制只开到 256）；512 和 1024 的图按需渲染、不进内存缓存，靠 Cloudflare 缓存。接口说明见[图标服务文档](../../server/crates/mod-icons/README.md)。旧的 Worker 服务已迁移到 <https://eve-icons.itworks.cc/>；两者的区别：后端的单个角标图地址是 `/badges/{old|new}/{名称}.png`，不支持旧服务的 `/badges/{名称}_{size}.png`。

## SDE 缓存（`MODULES` 里加 `sde`）

前端读 SDE 静态数据（物品、分组、dogma 等）时先问后端，后端没有或过期了才向 sde.evetech.net 取一次并存进数据目录的 `sde.db`（SQLite，上限 256 MB，按最久没读的先删）。只转发白名单里的表和纯数字 id，不是通用代理：接口是 `GET /v1/sde/<表>/<id>`、`GET /v1/sde/<小表>` 和 `GET /v1/sde/release`。

- 新鲜度跟着 CCP 的 release：索引（`/tranquility/latest/`，最多每 5 分钟看一次）里每张表有 `version`，表没变就一直有效；变了先返回旧数据，后台带 `If-None-Match` 重新校验；CCP 出错或被限流时继续用旧数据。404 只在内存里记 60 秒。
- 对 CCP 的请求都过共用的 ESI 闸门（`esi-gate.json`）：并发、429/`Retry-After` 冷却、每分钟错误预算和 ESI 请求共用；每张表最多 20 次/秒，本模块同时最多 4 个在途请求；同一个 key 的并发请求合并成一次。
- 地址默认 `https://sde.evetech.net`，测试时可用 `SDE_BASE` 指向别处；`USER_AGENT` 同其他模块。
- 运维接口 `/v1/admin/status` 的 `sde` 里有命中、过期、未命中、上游请求数和按表的请求排名。
- 后端没应答时，前端退回直连 CCP，每个浏览器是独立客户端，只受并发上限和 429/503 退避约束，不额外降频；前端在浏览器控制台运行 `__eveSdeStats()` 查看本页面发出的 SDE 请求数（按表，分 backend / fallback / direct）。

## 分享快照（`MODULES` 里加 `share`）

估价页的“分享”按钮把当前结果（物品、数量和当时的价格）存成一份快照，得到 12 位随机 id，链接是 `/appraisal?share=<id>`；打开链接的人能在“当时价格”和“实时价格”之间切换。不要求登录。快照存在数据目录的 `share.db`（SQLite，内容 zstd 压缩），不可修改、不可删除，再分享就是新的 id。

- 保存期限：`SHARE_TTL_DAYS`（天）；**不设置（默认）就不按时间过期**，此时只在存储超过 `SHARE_MAX_MB`（默认 256）时按“最久没被打开”的先删（LRU）。设置了天数的话，到期的快照读取时返回 404，后台每小时清理一次；存储上限仍然生效。
- 防滥用：只接受白名单里的类型（目前只有估价）；单份快照序列化后不超过 1 MiB（超了返回 413）；同一客户端 IP 每小时最多保存 `SHARE_PER_IP_PER_HOUR`（默认 20）份（超了返回 429，客户端 IP 的取法同实时房间）；被拒绝的请求不占次数。
- 接口：`POST /v1/share/snapshots`（`{ kind, data }`，返回 `{ id }`）和 `GET /v1/share/snapshots/{id}`（读取，缓存 5 分钟）。`/v1/admin/status` 的 `share` 里有快照数、占用字节和保存期限。
- 没启用这个模块时，前端不显示“分享”按钮；已有的分享链接在后端没启用时打不开。

## 3D 预览（`MODULES` 里加 `models`）

物品页的“预览”、装配圆环里的 3D 舰船和星系内地图里的天体、空间站要用游戏客户端的模型、贴图和特效配方。后端从 CCP 的资源服务器（`resources.eveonline.com`）按需转发文件，解码在浏览器里做。浏览器不能直接读那台服务器：请求带了 `priority` 头时它不返回跨域许可。

- 只转发预览用得到的目录和类型（模型 `.gr2`、贴图 `.dds`、配方 `.black`），而且必须在客户端的资源清单里，不能拿来下载别的文件。同一个 IP 每分钟最多让后端去下载 1200 个文件，已经存在本机的不算。
- 贴图可以只要不超过 256、512、1024 或 2048 像素的几级（文件地址后加 `?max=512` 这样的参数），天体和星系内地图上的模型用它，2048 的下载量约为原图的三成。缩小后的也存在本机，第一次要解压和重新压缩，一次只处理一张。
- 看过的文件存在数据目录的 `models/`，上限 `MODELS_MAX_MB`（默认 5120），超出先删最久没用的；删掉整个目录也没关系，会重新下载。
- 每天 `DAILY_CHECK_TIME` 检查一次客户端版本，变了就换新的资源清单，上一版的文件仍然能取，开着的旧页面不受影响。
- 文件地址以 `.bin` 结尾、按内容哈希命名、缓存一年，Cloudflare 默认就会缓存，不用另加规则，也不需要清缓存。
- 接口：`GET /v1/models/folder?path=res:/…`（一个目录的文件清单）和 `GET /v1/models/files/{目录}/{文件}.bin`。`/v1/admin/status` 的 `models` 里有客户端版本、文件数和占用空间。
- 没启用这个模块时，前端不显示任何 3D 入口。只想在前端关掉，设 `EVE_MODEL_PREVIEW=none` 后重建 web 容器。

## 实时房间转发（`MODULES` 里加 `relay`）

给“多人实时战斗统计”用：队员的页面或本机小程序每秒上传自己的汇总数据，后端按房间合并，只把汇总（成员速率、目标表、控制表）以变化量的形式广播给观看端。只在内存里，不落库，重启后房间消失。

- 创建房间 `POST /v1/relay/rooms` 得到 8 位房间码（A–Z、2–7）和房主令牌；队员只凭房间码加入，不要求登录；房主令牌只用于踢人（`POST /v1/relay/rooms/{码}/kick`）和关房（`.../close`）。
- 上传和观看都走 WebSocket：`/v1/relay/rooms/{码}/ws`。上传端先发 `hello` 再发 `bins`（每条消息不超过 2 KB，稳态每秒一条；连接内令牌桶容量 30、每秒补 2 条，用于掉线重连后补发）；观看端发 `sub`，可选 `every`（1–10 秒一次）和 `detail`（`members` 或只要队伍汇总的 `team`）。
- 限制：每房间 256 人；空闲 30 分钟、最长 6 小时关闭；每个 IP 同时最多 32 个连接、每小时最多建 10 个房间；全局最多 200 个房间（`RELAY_MAX_ROOMS`、`RELAY_MAX_MEMBERS` 可调）。客户端 IP 取 `CF-Connecting-IP`（Cloudflare 隧道会带上），没有时取 `X-Forwarded-For` 的第一项，再没有就共用一个桶。
- WebSocket 要能穿过你的反向代理或隧道（Cloudflare 隧道默认支持）；服务端不做 permessage-deflate。
- 带宽（序列化后的字节数，测试里 256 人的房间）：每人每秒一条上传约 330 B，256 人合计入站约 83 KB/s；观看端首次完整快照约 37 KB，之后只发变化的成员行（全员 DPS 都在变的战斗里，每秒约 256 行 × 120 B ≈ 30 KB/s 一个观看端，用 `every` 调到 2–5 秒或用 `team` 模式可降到每秒 4 KB 以下）。`/v1/admin/status` 的 `relay` 里有房间数、成员数、连接数和累计收发字节。
