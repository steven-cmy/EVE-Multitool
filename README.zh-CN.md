# EVE-Multitool

一个多语言支持的 Vue 3 + Vite 前端项目，面向 EVE 及游戏工具，旨在覆盖广泛的游戏辅助功能。

[English](README.md)

## 功能

- **物品浏览**：来自 EVE SDE 的分类、分组和物品详情，支持物品搜索
- **市场**：按市场分组浏览；物品页显示所选交易中心或星域的订单统计和价格分析：
  - 价格走势（高低区间、SMA/EMA 均线、布林带、高低通道、成交量/成交额、波动率、放量标记、对数坐标、全屏、导出 CSV 和 PNG），参数可调并保存在浏览器
  - 流动性评分、订单深度图和吃单滑点计算
  - 五大交易中心对比和搬运套利提示（点击后才请求数据）
  - 图表使用 [TradingView](https://www.tradingview.com/) Lightweight Charts™
- **时间**：EVE (UTC)、本地和多个时区时间，时间锁定，时间加减计算，Discord 时间戳，可分享的 `/time/<时间戳>` 链接
- **采集**：气云价格与每 m³ 收益
- **精炼**：按设施、改装件、安全等级、技能、植入体和税率比较矿石精炼价值与直接出售
- **估价**：粘贴物品清单，按市场价（最优单价或 5% 价）或 CCP 参考价估值
- **工业**：制造材料、作业费用与利润，制造树，发明，从 ESI 读取蓝图（暂不支持研究、复制和反应）
- **装配**：
  - 最多 8 个标签页，圆环和列表视图，拖放，撤销/重做，模拟历史与快照
  - 实时属性，技能预设或从 ESI 导入技能，反应装甲开关，逐项设置增效剂副作用
  - 货舱、无人机舱、舰载机仓、植入体和增效剂；估价，可复制到批量购买（Multibuy）或打开估价页
  - 装配保存在浏览器本地，分享链接，导入（EFT、DNA、XML、ESI JSON、ESF 链接、ESI 角色装配）和导出（EFT、DNA、XML、ESF、ESF 链接、ESI JSON）
- **RDF 计算器**：猖獗站点掉落、有效血量和每小时收益估算

ESI 导入（装配、技能、蓝图）需要手动填入访问令牌和角色 ID。

## 语言

界面支持 English、简体中文、Deutsch、Español、Français、日本語、한국어、Русский 共 8 种语言。物品名和星系名按界面语言显示，取自 EVE SDE。

## 环境要求

Node.js 26（见 `.nvmrc`）。

## 部署

### 本地构建

```sh
npm install
npm run sde:index
npm run build
```

### 本地运行（不使用 Docker）

```sh
npm run preview
```

### 使用 Docker 部署

此项目包含一个多阶段 Docker 构建，并使用 Nginx 提供生产构建结果。

1. 构建 Docker 镜像：

```sh
docker build -t eve-multitool .
```

2. 运行容器：

```sh
docker run --rm -p 8080:80 eve-multitool
```

3. 在浏览器中打开 `http://localhost:8080`。

若更改源代码后需要重新构建，请先运行构建命令，然后重新构建 Docker 镜像。

Docker 构建过程中会自行生成 SDE 索引，因此需要能访问外网。

### 自定义 Nginx 配置

Docker 镜像使用仓库中的 `nginx.conf` 来配置静态文件服务。

### GitHub Pages

`.github/workflows/pages.yml` 在每次推送到 `master` 时部署，并每天部署一次以更新 SDE 索引。

### EVE SSO 登录与隐私

登录是纯前端的 OAuth2 授权码 + PKCE 流程：只发送公开的 `client_id` 和 `code_verifier`，**没有 client secret**，也绝不能把 secret 放进仓库或打包产物。

- 在 `.env.development` / `.env.production` 里设置 `VITE_EVE_ESI_CLIENT_ID`（`client_id` 是公开信息）。
- 在 <https://developers.eveonline.com/applications> 登记回调地址，必须与 `<站点域名><base 路径>sso/callback` 逐字符一致：本地开发是 `http://localhost:5173/sso/callback`，GitHub Pages 是 `https://<用户>.github.io/<仓库>/sso/callback`。每个环境各登记一条。
- 只申请只读 scope（技能、蓝图、资产、角色工业任务，可选建筑名称），并且增量申请：登录时只要技能，其余在工具里点“导入”时才申请。不申请任何写权限和军团权限。
- token：access token 只在内存里；refresh token 存在 `localStorage`，闲置 30 天作废。退出会清除本机数据并向 CCP 撤销 token。
- 启用严格的内容安全策略（Pages 用构建出的 `index.html` 里的 meta，Docker 用 `nginx-security.conf` 的响应头，两份内容由测试保证一致）。日志里的 token 和授权码会被脱敏。
- 依赖由 lockfile 锁定（`npm ci`），升级走 Dependabot 的 PR。
- 验证状态（2026-12-02）：已用真实 EVE 角色走通登录。**待验证**（尚未观察到，不要当作已确认）：只凭 `client_id` 能否刷新 token、refresh token 是否轮换（代码在响应带新 token 时一律保存新的）、浏览器能否直接调用撤销端点（CORS；失败只记录日志，不影响本机退出）。
- 纯前端无法彻底防住 XSS，所以设计上是“限制损失”：只读 scope、短有效期、可随时撤销。你可以随时到 CCP 的[第三方应用管理页](https://developers.eveonline.com/authorized-apps)撤销授权。

## 开发

### 推荐 IDE 配置

- Visual Studio Code
- 安装 Volar Vue 3 插件
- 禁用 Vetur（如果已安装）

### 安装依赖

```sh
npm install
```

### 生成 SDE 索引

物品浏览、物品与星系搜索、采集和装配依赖 `public/sde/` 下的 JSON 文件，它们从 EVE SDE 生成，不提交到仓库。
首次构建或启动开发服务器前运行一次；SDE 更新后，或拉取到 `scripts/build-sde-index.mjs` 的改动后，需要重新运行：

```sh
npm run sde:index
```

### 启动开发服务器

```sh
npm run dev
```

`npm run dev` 和 `npm run build` 会先把装配引擎数据复制到 `public/esf/`（`npm run esf:data`）。

### 生产构建

```sh
npm run build
```

### 类型检查

使用 Vue TypeScript 检查器处理 `.vue` 导入（`npm run build` 也会执行）：

```sh
npm run type-check
```

### 代码风格检查

```sh
npm run lint
```

`npm run lint:fix` 自动修复可修复的问题，`npm run format` 用 Prettier 格式化 `src/`。

### 运行测试

#### 单元测试

```sh
npm run test:unit
```

该命令以监听模式启动 Vitest；只运行一次请用 `npx vitest run`。

#### 端到端测试

```sh
npx playwright install
npm run build
npm run test:e2e
```

对于特定浏览器或调试选项，请使用 Playwright 支持的相同标志。

## 项目结构

```text
src/
  views/        页面
  components/   按功能分组的界面组件
  router/       路由文件
  tools/        功能逻辑（fitting、industry、appraisal、market、reprocess、br）
  api/          ESI、SDE、市场和图片客户端及缓存
  stores/       Pinia store
  i18n/         每种语言一个 JSON 文件
scripts/        SDE 索引与装配数据脚本
e2e/            Playwright 测试
fixtures/       装配与工业的参考数据
```

## 新增工具

1. 在 `src/views/` 添加页面，组件放 `src/components/<Tool>/`，逻辑放 `src/tools/<tool>/`。
2. 添加 `src/router/<tool>.ts`，并在 `src/router/index.ts` 的路由中展开它。
3. 在 `src/tools/registry.ts` 的 `tools` 中注册并指定分组；导航栏和首页都从这份列表生成。
4. 在 `src/i18n/` 的每个文件中添加文案；单元测试会检查各语言的 key 是否一致。
