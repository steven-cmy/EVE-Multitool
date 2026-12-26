# 图标服务

[English](README.en.md)

按 typeID 提供 EVE Online 物品图标，是后端的一个模块（`MODULES` 里加 `icons`）。图标由服务端从 CCP 官方数据生成并存在本地数据目录，不依赖 CI 和对象存储。

接口挂在 `https://<后端域名>/v1/icons/` 下；配置了独立的图标主机名时，同一套接口也在 `https://<图标主机名>/` 根路径提供。主机名、生成时间、磁盘占用和缓存清理见[部署文档的“图标”一节](../../../deploy/docker/README.md#图标modules-里加-icons)。

旧的图标服务（独立仓库 [eve-icons](https://github.com/steven-cmy/eve-icons)，Cloudflare Worker + R2）已迁移到 <https://eve-icons.itworks.cc/>，最大尺寸 256。本项目不使用它。

## URL

| URL | 结果 |
|---|---|
| `/{typeID}_{size}.png` | 默认风格（`old`）的图标 |
| `/{style}/{typeID}_{size}.png` | 指定风格的图标 |
| `/{style}/{typeID}_{size}_bpo.png` | 该物品的蓝图原版外观 |
| `/{style}/{typeID}_{size}_bpc.png` | 该物品的蓝图拷贝外观 |
| `/clean/{typeID}_{size}.png?overlays=…&add=…&badges=…` | Clean 底图加上自选角标 |
| `/compose/{size}.png?icon=…&background=…&overlay=…&badges=…` | 自由组合各图层 |
| `/` 或 `/openapi.json` | 整个接口的 OpenAPI 3 描述 |
| `/badges.json` | 所有角标名称 |
| `/badges/{old\|new}/{名称}.png` | 单个角标图（16×16） |
| `/types/{typeID}.json` | 该物品有哪些角标，是否有蓝图拷贝外观 |
| `/build.json` | 图标对应的游戏版本号 |

**风格**

| 风格 | 内容 |
|---|---|
| `old`（默认） | 旧版带光泽的科技等级角标 |
| `new` | 游戏当前的科技等级角标 |
| `bonus` | 在 `new` 基础上增加槽位和 Alpha/Omega 角标 |
| `clean` | 不带角标 |

**尺寸**为 32、64、128、256、512、1024，其他尺寸返回 400。32 和 64 用 64 像素图标。游戏客户端里自带更大原图的物品（舰船、无人机、建筑等带模型的物品，以及少数图标文件本身大于 64 像素的物品），128 用原生 128，256、512 用原生 512（256 由它缩小），1024 由它放大，角标按同样比例放大。其他物品只有 64 像素，大尺寸是放大。蓝图、反应公式、遗物和涂装不使用大图。

**蓝图外观**：蓝图的 `_bpo` 和不带后缀的地址相同，`_bpc` 是拷贝。对其他物品，两个后缀会给图标套上蓝图背景和叠加层。反应公式没有拷贝外观，遗物两种都没有。

**自定义角标**（`overlays`、`add` 只支持 `clean` 风格）：

- `overlays`：画物品本来就有的角标。逗号分隔的类别（`meta`、`module`、`clone`）或单个角标名；`none` 表示不画。
- `add`：画指定的角标，不管物品是否带有。按顺序叠加，同一角落后画的盖住先画的。
- `badges`：角标图案，`old`（默认）或 `new`。

角标名见 `/badges.json`，前缀决定位置：`meta-*` 左上、`clone-*` 右上、`module-*` 右下。`meta-t4`（两套都有）和 `meta-early-t1`、`meta-early-t2`、`meta-early-t3`（最早的科技等级图案，只在 `old`）是客户端里有、但没有物品使用的角标。

示例：

- `/clean/2048_128.png?overlays=meta,module&badges=new`
- `/clean/648_64.png?add=meta-faction,clone-omega`
- `/clean/648_64_bpc.png?add=meta-t2`

**自由组合**（`/compose/{size}.png`）：每一层都可以不写，按背景、图标、叠加层、角标的顺序画。

- `icon`：物品的 typeID，用 `clean` 底图。
- `background`、`overlay`：蓝图背景和叠加层，各自选 `bpo` 或 `bpc`。叠加层只给下面的图加颜色，所以下面要有图标或背景。
- `badges`：逗号分隔的 `样式:角标名`，样式是 `old` 或 `new`，可以混用；每个角最多一个。
- 结果不进服务端内存缓存，同时最多画 4 张，其余排队。

例如 `/compose/128.png?icon=587&background=bpc&badges=old:meta-t2,new:clone-omega`。前端的“图标组合”页（`/icons`）可以在界面上拼出链接。

## 响应

- 允许任何来源跨域使用（`Access-Control-Allow-Origin: *`），只接受 GET 和 HEAD。
- 图片 30 天内直接用缓存，超过一天的会在后台更新（`public, max-age=86400, stale-while-revalidate=2592000`）；找不到返回 404，缓存 5 分钟。
- 只有直接返回原图（64 像素、不加自选角标）时带 `ETag`。

## 版权

图标是 CCP 的资产，依 [EVE 开发者许可协议](https://developers.eveonline.com/license-agreement)使用。生成器是 TurtleTools 的 `eveicongenerator`，见 [server/vendor/turtletools](../../vendor/turtletools/VENDOR.md)。
