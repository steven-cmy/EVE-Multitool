# EVE-Multitool

面向 EVE Online 玩家的多语言工具箱：Vue 3 + Vite 网页前端，可选配 Rust 后端和本机日志小程序。非官方项目。

[English](README.en.md)

## 功能

按站内导航的顺序排列。

### 物品与市场

- **物品浏览**：来自 EVE SDE 的分类、分组和物品详情，支持物品搜索；详情页标签（点开才加载）：被使用（技能→需要它的物品、材料→产物、弹药→武器、限定装备→舰船）、配合使用（武器→弹药、舰船→限定它的物品）、工业（含 ME 的材料与技能，可导入工业工具）、流程（蓝图或反应配方每个活动的输入、输出、技能和时间）、行星开发和采矿（仅相关物品显示）
- **市场**：按市场分组浏览；物品页显示所选交易中心或星域的订单统计和价格分析：
  - 价格走势（高低区间、SMA/EMA 均线、布林带、高低通道、成交量/成交额、波动率、放量标记、对数坐标、全屏、导出 CSV 和 PNG），参数可调并保存在浏览器
  - 流动性评分、订单深度图和吃单滑点计算
  - 五大交易中心对比和搬运套利提示（打开标签后自动加载；后端不可用时点击才请求数据）
  - 图表使用 [TradingView](https://www.tradingview.com/) Lightweight Charts™
  - 订单列表：公开的单品合同（需要后端）、建筑市场和自己挂单的标记（登录授权后）、几个交易中心或全部星域（全部星域需要后端）

### 估价

- **估价**：粘贴物品清单，按市场价（最优单价或 5% 价）或 CCP 参考价估值。认得物品栏、货柜扫描、合同物品、EFT 配装、击杀报告（掉落 / 摧毁）和战利品记录，物品名在任何界面语言下都能匹配。合计只含从市场取到的准确价格；蓝图副本（没有市场订单）在旁边单独给一个估价区间：下限 = 重做一份的成本（T1 按拷贝费；T2 按期望发明成本（T2 原图按不存在处理）；T3 按逆向工程期望成本；势力等特殊蓝图为 0），上限 = 造的人最多愿意付的价（成品收入 − 按合同 ME 算的材料 − 任务费 − 利润），价格统一用 CCP 参考均价。未发布的物品不估价。没写明版本的蓝图默认按副本估，可以逐个或整体切换副本 / 原版（原版按市场价；只有 T1 蓝图有原版，其余只能是副本，不显示切换）。深渊装备不按市场价估。有后端时，深渊装备和只在合同里流通的物品按公开单品合同的挂价给出区间（来自 EVE Ref 快照，是挂价不是成交价）；否则标为未估价。「成交模式」可按挂单逐档累计到估价数量。可以填一个系数（百分比，例如 90），单价、小计和合计都乘以它并高亮标明，分享的快照也带上系数

### 工业与资源

- **采矿与采气**（`/mining`，旧的 `/harvest` 重定向到气云页签）：矿石、冰、月矿和气云价格，按舰船、采矿模块、晶体、增幅器、技能、植入体、指挥爆发算每小时采集量（m³）与收益；比较直接卖、压缩后卖和精炼，含装满舱时间、往返卸货和运输船趟数（晶体、堆叠和加成数字在游戏内核对前标“估算”）
- **精炼**：按设施、改装件、安全等级、技能、植入体和税率比较矿石精炼价值与直接出售
- **行星开发**（`/pi`）：规划 P0–P4 生产链（数量、工厂、买还是自产、海关税、每小时 ISK）；按手上的星球类型判断能做哪些产物；读取自己的殖民地（需登录授权）；提取器衰减模型。提取器和殖民地速率尚未用实机数据核对，界面标为估算
- **工业**：制造材料、作业费用与利润（含销售税 / 经纪费与每槽位小时 ISK），NPC / Raitaru / Azbel / Sotiyo 与最多 3 个工程改装件（数值读 SDE，按星系安等放大），技能来源（登录用 ESI 技能，未登录按全 V，可手填 / 一键预设），T2 蓝图副本（BPC）与从发明工具一键带入，任务拆分提示与采购清单一键复制，制造树，从 ESI 读取蓝图。研究（ME / TE）、复制、发明、逆向工程和反应都是同一页里的活动：用顶部活动标签（或示意图下方的活动栏）切换，会带上当前蓝图；原来的 `/research`、`/copying`、`/invention`、`/reverse-engineering`、`/reaction` 路径重定向到 `/industry?activity=…`。示意图上的任务计数按你的槽位（1 + Mass Production + Advanced Mass Production）显示，控制范围显示星系，输入 / 输出位置、付款人和设施框点开设施与价格设置，蓝图槽点开蓝图选择，节点点击可固定材料提示框，「开始」改成「加入计划」（把产物和数量加入生产计划）；宽度小于 720 px 时示意图隐藏，下方的卡片包含同样的数字
- **反应**：在 Athanor / Tatara 里跑反应配方（工业页的「反应」活动，`/industry?activity=reaction`）：材料、时间、任务费、利润与每小时 ISK，含反应改装件（SDE 属性 2713 / 2714，低安 ×1.0、零安 ×1.1，高安不能装）、Reactions 技能与多级反应链；从配方或产物的物品详情页进入。材料取整与「配方组 → 改装件类型」的映射在游戏里核对前都是估算
- **生产计划**（`/industry/plan`）：选择产物和数量，展开完整产业链（T1 → T2、反应 → 组件 → 原料），按物品合并需求并按各工具规则统一取整一次，逐个物品选择购买 / 自制 / 自动并排对比，也可以一次全部购买、全部自制或按最低成本选择，或者按流程（制造、反应、蓝图、行星开发、精炼、采矿）分别选，以从左到右的流程图呈现（原材料在左、成品在右；点卡片高亮整条链路，◂ 折叠上游，也可切回缩进列表），任务清单（时间与任务费）、按地点列出的物料清单（可以复制需购买的、缺少的或全部，可按活动类型分组）、自产原料、材料与产物各自独立的价格档案、销售税与经纪费、每个成品可在这份计划里自定义售价（没有售价时只算总成本和单位成本）、蓝图拷贝也能当成品（T2 发明、T3 逆向工程或 T1 拷贝，到蓝图拷贝为止不继续制造，失败的摊进成本，参考售价取公开合同里较低的挂价，税费按自己挂合同估算，可以手填）、利润、每小时 ISK（利润 ÷ 从开工到成品备齐的总时间）、按活动分别设置的设施档案。没有蓝图库时 T1 蓝图按 ME 10 / TE 20 假设，T2 蓝图走发明，均标注为假设。「蓝图库与库存」标签页把 ESI 蓝图（可多角色，增量授权 `esi-characters.read_blueprints.v1`，手动刷新）与手填 / 粘贴 / JSON 导入的蓝图合并，用真实 ME / TE 与 BPC 流程数取代假设（已有的 T2 蓝图不再发明），并在决定造 / 买之前先扣掉 ESI 资产（可按位置过滤）或粘贴的库存；没有授权时全部可手填。从物品详情页的工业标签进入；逐物品最优推荐（自底向上动态规划，固定的节点当常数，需求展开迭代到稳定），目标可选最低成本（可给每个任务小时折价）/ 最高每小时 ISK / 最短时间 / 最少资金占用（可设最低利润）/ 资金回报率最高（可设占用上限；最高每小时 ISK 和后两个逐个组件换着试，把整份计划按时间走一遍再比），材料可以一开始买齐，也可以每隔几天赶在用到之前分批买，顶部「当前 vs 最优」可一键采用或重置；T2 BPC 买或发明、T1 BPC 买或拷贝、其他组件的蓝图使用已有的 / 自行拷贝 / 购买拷贝 / 购买原版、解码器不用 / 自动 / 指定并有对比表（BPC 价格可手填，没填时取公开合同里较低的挂价；解码器价格取市场）。多角色：顶部面板选择哪些角色档案参与（各自有自己的技能，可来自 ESI、手填或预设），按各角色技能算出制造 / 科研 / 反应槽位（1 + Mass Production / Advanced Mass Production、Laboratory Operation / Advanced Laboratory Operation、Mass Reactions / Advanced Mass Reactions；技能 typeID 按名字在 SDE 查，槽位公式沿用游戏通行规则，标注为估算），逐角色重算每个任务的耗时与任务费，并在槽位限制内自动分配任务（技能不满足蓝图要求的角色不会被分到该任务，也可逐个任务指定角色），给出每个角色的负载、轮数和「超出槽位」警告；技能不够的提示按技能合并，写明需要几级、谁缺、影响哪些任务，只影响时间、成功率或产率的另外列。任务按蓝图流程上限和可选的每任务最长小时拆分，每个任务各自对材料取整；发明（按尝试次数）和拷贝（按份数）也按同一个小时上限与 30 天上限拆分，耗时先乘系数再对每个任务取整一次，并占用科研槽位。手改 ESI 角色的技能后仍保留 ESI 来源，手改的技能作为覆盖层叠加在 ESI 技能之上。ESI 在跑任务（`esi-industry.read_character_jobs.v1`，只读，仅手动刷新）占用对应角色的槽位并提示重复开工，也可选择把产出算作库存。每种成品可以设优先级和要求完工的时间，自动排程据此安排（多种成品共用的组件按最紧急的安排），赶不上时写明预计延误多久、卡在哪一步；多份计划之间会提示槽位冲突（哪几份、什么时间段、缺几个槽位），尚未开始执行的计划可以合并为一份新计划一起排程。「批次与剩余」标签页显示剩余产物，并对比多轮生产时结转与不结转。纯计算在 `src/modules/industry/domain/plan/`

### 装配与战斗

- **装配**：
  - 最多 8 个标签页，圆环和列表视图，拖放，撤销/重做，模拟历史与快照
  - 实时属性，技能预设或从 ESI 导入技能，反应装甲开关，逐项设置增效剂副作用
  - 货舱、无人机舱、铁骑舰载机挂舱、植入体和增效剂；估价，可复制到批量购买或打开估价页
  - 支持 Upwell 建筑（堡垒、工程复合体、精炼厂等）：服务槽、量子芯、建筑改装件、Standup 舰载机，全功率状态、燃料消耗，按安全等级计算加成并停用不能上线的装备
  - 指挥加成来源（标准加成或另一套装配）和环境影响（虫洞天象、超阈限风暴、深渊天气、入侵等），随保存和分享链接带上
  - DPS 模拟：按距离、时间、目标速度或信号半径画 DPS、齐射和累计伤害曲线，计入炮台命中、导弹应用、无人机、停滞缠绕和目标标记；最多同时比较 4 个目标（预设抗性、自定义或另一套装配）；横轴为时间时可以打开“按接近过程计算”，让两船按设定的速度和角度移动，导弹按实际命中的时刻计入
  - 登录后左侧列表按角色和舰船显示保存在游戏里的装配，点开直接编辑，保存即同步到 ESI；也可另存到其他角色或本地，或删除（ESI 不提供军团装配）
  - 优化槽位顺序：按哪些装备会超载和各自的优先级，重排高中低槽，减少相邻装备受到的热量损伤；先看前后对比再应用，可以撤销；标为超载的装备直接显示现在比优化后早烧毁百分之几
  - 装配保存在浏览器本地，分享链接，导入（EFT、DNA、XML、ESI JSON、ESF 链接）和导出（EFT、DNA、XML、ESF、ESF 链接、ESI JSON）
- **母星（POS）**（`/starbase`）：选控制塔和母星建筑，计算 CPU、能量栅格、护盾抗性（含叠加惩罚）、炮台用各种弹药的理论 DPS 和射程，以及燃料块、势力宪章和增强用锶包合物的消耗与可维持时长；配置写在网址里，可直接分享。和舰船装配工具分开
- **RDF 计算器**：猖獗站点掉落、有效血量和每小时收益估算
- **战报**：从一封击毁报告或星系与时间出发，找出相关战斗，统计每一方的 ISK、点数和舰船，相似战斗分组、可手动合并或拆开；也可以按联盟 / 军团查一段时间内的全部战斗（数据来自 zKillboard 和 ESI）
- **日志分析**（`/log-analysis`）：离线合并多名队员的战斗日志（只在浏览器里解析，不上传），按玩家看伤害、维修、中和和被控；实时统计本机游戏日志（Chrome / Edge 直接读文件夹，其他浏览器用本机小程序）；团队房间只共享每秒汇总（需要后端）
- **角色情报**（`/intel`）：按名称或 ID 查角色、军团、联盟的公开档案、雇佣记录和战斗画像（爱用舰船、常去地点、常见配装），只用公开数据（ESI、zKillboard、EveWho）
- **总览编辑器**（`/overview`）：导入游戏导出的总览 YAML（只在浏览器里读取），编辑标签页、预设显示的物品组和状态、色标与背景颜色、列和舰船文字，以及锁定线、伤害提示等零散开关，按游戏内的样子实时预览总览列表与太空里的 bracket（小队、会战、刷怪、挖矿、深渊、ESS、领地、探索、跑路和运货各有几套场景，可以点列标题排序、按住左键转动视角、锁定目标、开关自己的装备），再导出给游戏导入；Chrome 和 Edge 里可以直接保存回打开的文件；有没保存的改动时，导入别的配置会先确认；也能选中客户端的 `prefs.ini`，同步修改“始终显示舰船文字”那一行（浏览器打不开时给出手动修改方法）；能列出还没被任何预设收录的物品组，当前大版本新加的组带 NEW 标记
- **文本编辑器**（`/text-editor`）：编辑角色个人信息、军团描述和公告、频道和舰队的 MOTD、邮件、装配描述、建筑信息等游戏内文字，按游戏的字号、底色和混色方式显示，可以和源码对照着改；支持粗斜下划线、颜色和不透明度、任意字号、链接、渐变、按字宽对齐列、查找替换和几套模板；字数按游戏保存的原文计算，超出上限时标红，“压缩”去掉看不出效果的标签，频道 MOTD 还会嵌套标签，少占字数；可以按名称读入角色或军团的公开描述，草稿只存在浏览器里。能按名称或编号插入游戏内链接（物品、星系、空间站、角色、军团、联盟、装配、击毁报告、战争）；频道、总览、共享设置等链接只能从游戏里拿，粘贴一次后存进“我的链接”，以后点一下插入。邮件可以在游戏里打开或直接发送，舰队老板可以替换舰队 MOTD，都要先预览再确认；装配描述在装配工具的“另存为”里写

### 导航与时间

- **星图**（`/map`）：新伊甸 2D / 3D 星图，着色选项的分组和游戏内新星图一致（安等、主权、势力战争、行星、小行星带矿石、工业成本、击杀等；击杀近 1 小时来自 ESI，24 小时和 7 天需要后端；海盗入侵的腐败和镇压、势力战争的优势值、民兵和近 24 小时海盗、警察舰船被毁、主权变更记录也需要后端；登录后可看自己和军团的资产、成员、舰队、可用代理人、扫描范围等），2D 放大后每个星系画成写着数值的圆，点可以按星座或星域合并，标出官方地标，前线类型按占领方和星门推算，记住上次用的着色，登录后可一键移到角色所在的星系，星系详情、官方简介与最近击杀、本地标记、路线规划（每一段可选过星门或跳跃，跳跃之间能插入过门；中途每一站都能换成别的星系，标出 NPC 空间站、可停靠和只能驻留的建筑，以及落点近 7 天的疑似投送次数（按击杀推断，需要后端）；估算用时、同位素、冷却和疲劳；能自动找最快的走法，或限制到达时的疲劳；要避开的星系记在本机；可以复制链接分享整条路线）、跳桥（自己填写或成批粘贴，只存在本机，分有权限和无权限画在图上，路线可以走有权限的；登录后可按建筑名查找角色能看到的）、导航（登录后按角色所在的星系更新下一个星系、倒计时、剩余和到达时间，自动识别手动或自动导航；走偏、换船、前方有堵门时可重新规划）、堵门（按最近 1、3、6 或 24 小时星门旁的击杀算出每道星门的热度，在图上标出普通堵门、炸弹堵门和舰队战，列出对方大概人数和主要船型，路线可以避开；需要后端），可把路线作为自动导航路点发送到游戏。放大到头后停一下再继续放大，就进入画面中间的星系（`/map/<星系 ID>`），缩小到头同理回到星图，2D / 3D 不变。星系里面按游戏内的坐标和轨道画出恒星、行星、卫星、小行星带、星门和 NPC 空间站（含虫洞星系），连线从星门指向目的地星系；重叠的图标合成一处，停在上面展开列表；实体列表里卫星收在行星下面；可选中查看详情、测距，小行星带列出每种矿石的小行星数；同时显示近 1 小时跳跃、刷怪和击杀、行星类型统计，并与行星开发工具互相链接。玩家建筑不在静态数据里，图上没有
- **代理人**（`/agents`）：按种类（定位、科研、职业、势力战争等）、等级、部门、安全等级、势力和军团筛选全部代理人，按跳数排序，可按空间站或星系合并；登录后标出现在能不能接、还差多少声望。史诗任务页（`/agents/epic`）列出每条线的步骤、分支和每一步找谁。系内地图里的空间站和太空信标也列出代理人。数据来自 SDE，只有太空信标的名称取自游戏客户端（`node scripts/build-agent-sites.mjs` 手动更新）
- **副本地图**（`/dungeons`）：按名称、种类、势力和难度查找战斗地点，任务页（`/dungeons/missions`）另列出要交的物品、奖励和限时奖励；同名的不同版本列在一起，写出各自的特征（wiki 的标题、只有这一版才有的建筑，或者数量）。点开后是 3D 图：总览把各间排开、画出门通向哪间，点一间进去看游戏里的进场提示、这一间的怪，和加速门、炮台、箱子、首领建筑、刷怪点的位置，选中后写出离落点多远，门还写出能进的船；缩小到头再继续缩小回到总览。站点、任务和奖励来自 SDE，房间、摆放物和进场提示来自游戏客户端（生成索引时下载）。刷怪点、门后的落点和一部分门的去向是推断的，页面上写明。怪只写在哪一间、离落点多远；图上的刷怪点只表示那里可能刷怪，不写是哪群怪。刷什么怪、分几波、掉什么整理自 EVE University Wiki（CC BY-SA 4.0，数据和授权在 `src/modules/dungeon/data/`），怪的数值来自 SDE：总表按波次、房间或船级分组，扰频和扰断在表里和图上高亮；和客户端对不上的标“未核对”，wiki 没有写的写“未知”。「装配检查」选一套已保存或粘贴的装配，按波次（或几波叠加）写出有效维修、炮和导弹的第一轮、毁电后的电容、网子和电子战对船的影响，以及最多能叠到第几波；算的是上限，不计命中和走位。一波或几波的伤害可以存成装配工具的伤害预设
- **虫洞**（`/wormhole`）：按等级、固定洞去向、效应、行星和是否破碎筛选全部虫洞星系；星系页列出固定洞、可能的随机洞、效应数值、天体和 zKillboard 击杀活跃时段；外观识别（`/wormhole/identify`）按信息窗口的去向和最大舰船尺寸缩小范围，再用客户端的成品图比对对面的天空，也可以换成能转动的虫洞（标出核心区和光晕区，可切换剩余质量和时间）或对面的整片天空，这两种要后端的 `models` 模块；另有虫洞类型对照表（来源 × 去向、质量、寿命）。数据来自 SDE，只有固定洞和虫洞来源用 Tripwire 的社区资料（`node scripts/build-wormhole-statics.mjs` 手动更新）
- **时间**：EVE (UTC)、本地和多个时区时间，时间锁定，时间加减计算，Discord 时间戳，可分享的 `/time/<时间戳>` 链接

### 账号与其他

- **登录与角色数据**：EVE SSO 登录（可多角色），在「角色数据」页手动导入技能、蓝图、资产、工业任务和行星殖民地，供各工具使用；数据只存在本浏览器
- **首页与搜索**：全站物品搜索、最近使用的工具，以及外部小游戏 [Fitdle](https://fitdle.itworks.cc/) 的入口

装配工具里从 ESI 导入技能目前仍需手动填入访问令牌和角色 ID；其他功能使用 SSO 登录。

## 语言

界面支持 English、简体中文、Deutsch、Español、Français、日本語、한국어、Русский 共 8 种语言。物品名和星系名按界面语言显示，取自 EVE SDE。

## 架构总览

- **前端**（本仓库的 `src/`）：静态 Vue 3 站点。正式站用 Docker Compose 自托管，GitHub Pages 只放 `develop` 分支的开发版预览。前端可以独立工作：ESI、SDE 文件、zKillboard、EveWho 和图标服务浏览器都能直连。依赖后端的功能有：公开合同价格、全部星域订单、24 小时 / 7 天击杀着色、堵门识别、疑似投送次数、海盗入侵、势力战争优势值、团队房间。
- **后端**（可选，`server/`）：Rust 服务，对同样的公开数据做缓存和聚合（市场订单、击杀记录、图标、SDE 文件、实时房间转发）。前端会探测它并把它当加速层；后端不可用时前端自动退回直连。部署见 [deploy/docker/README.md](deploy/docker/README.md)，接口描述见 `contracts/openapi.json`。
- **日志 helper**（可选，`helper/`）：运行在玩家本机的小程序，读取 EVE 游戏日志并交给日志分析工具。见 [helper/README.md](helper/README.md)。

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

### 运行时配置（一个镜像，任意域名）

换成自己的域名或 SSO 应用不需要重建镜像。容器启动时会按下面的环境变量生成 `/config.js`，前端优先读它，没设的项退回构建时的 `VITE_*` 默认值；一个都不设时行为与以前完全一致。

| 变量 | 含义 | 构建时默认值 |
| --- | --- | --- |
| `EVE_SSO_CLIENT_ID` | EVE SSO 的 `client_id`（公开值；回调地址始终是 `https://<你的域名>/sso/callback`） | `VITE_EVE_ESI_CLIENT_ID` |
| `EVE_STATUS_URL` | 页脚的状态页链接 | `VITE_STATUS_URL` |
| `EVE_BACKEND_BASE` | 后端地址，不带结尾斜杠 | `VITE_BACKEND_BASE` |
| `EVE_MODEL_PREVIEW` | 填 `none` 关掉 3D 预览；不设时后端启用了 `models` 模块就有 | `VITE_MODEL_PREVIEW` |
| `EVE_ICON_SERVICE_BASE` / `EVE_ICON_SERVICE_FALLBACK_BASE` | 物品图标服务 | `VITE_ICON_SERVICE_BASE` / `VITE_ICON_SERVICE_FALLBACK_BASE` |

```bash
docker run --rm -p 8080:80 -e EVE_SSO_CLIENT_ID=<你的 client id> eve-multitool
```

地址类的变量填 `none` 表示在运行时关闭对应功能。值只接受白名单字符（不合法的会被忽略，日志里提示变量名），不可能借此注入脚本。后端和图标服务的域名会自动加进内容安全策略（`connect-src` / `img-src`）。GitHub Pages 这类静态托管带的是一个空的 `config.js`，继续用构建时的值。

### 自定义 Nginx 配置

Docker 镜像使用仓库中的 `nginx.conf` 来配置静态文件服务。

### GitHub Pages

`.github/workflows/pages-develop.yml` 在每次推送到 `develop` 时部署，并每天部署一次 `develop` 以更新 SDE 索引。Pages 是开发版预览，不是正式站的备用：它连接的是已发布的后端，`develop` 里需要新后端接口的功能，在后端发布之前可能不可用。页脚和关于页的版本号带 `+dev.<短提交号>` 后缀，正式镜像不带。

GitHub 只按默认分支（`master`）上的工作流文件执行定时和手动触发。Settings → Environments → `github-pages` 的部署分支要同时允许 `develop`（推送触发）和 `master`（定时触发，构建内容仍是 `develop`）。

只有它读取仓库变量：`VITE_STATUS_URL`（Settings → Secrets and variables → Actions → Variables，可选，页脚的状态页链接，不设则不显示）。镜像构建、部署、后端和 helper 不使用任何仓库变量或 secret（推送镜像用自带的 `GITHUB_TOKEN`），它们的配置放在部署环境里。

### EVE SSO 登录与隐私

登录是纯前端的 OAuth2 授权码 + PKCE 流程：只发送公开的 `client_id` 和 `code_verifier`，**没有 client secret**，也绝不能把 secret 放进仓库或打包产物。

- 在 `.env.development` / `.env.production` 里设置 `VITE_EVE_ESI_CLIENT_ID`（`client_id` 是公开信息）。
- 在 <https://developers.eveonline.com/applications> 登记回调地址，必须与 `<站点域名><base 路径>sso/callback` 逐字符一致：本地开发是 `http://localhost:5173/sso/callback`，GitHub Pages 是 `https://<用户>.github.io/<仓库>/sso/callback`。每个环境各登记一条。
- 读权限按需增量申请：登录时只要技能，蓝图、资产、工业任务、行星殖民地、建筑名称、按名称搜索建筑、建筑市场、自己的订单、角色位置、克隆体、所乘舰船、是否在线、跳跃疲劳、游戏内装配、声望、联系人和所在舰队在用到对应功能时才申请。写权限只有五个：`esi-ui.write_waypoint.v1`，只在星图里把路线发送到游戏时申请；`esi-ui.open_window.v1`，只在点“在游戏里打开”（合同、角色情报、邮件）时申请；`esi-mail.send_mail.v1`，只在文本编辑器里直接发送邮件时申请；`esi-fleets.write_fleet.v1`，只在文本编辑器里替换舰队 MOTD 时申请；`esi-fittings.write_fittings.v1`，只在装配工具里保存或删除角色的游戏内装配时申请（五个以及 `esi-fittings.read_fittings.v1` 都要在你的 EVE 开发者应用里勾选）。军团权限只有星图会申请：选军团成员时要 `esi-corporations.track_members.v1`，选军团资产各项时要 `esi-assets.read_corporation_assets.v1`（两者还要求角色有游戏内职权 Director），选“按声望”时要 `esi-corporations.read_contacts.v1` 和 `esi-alliances.read_contacts.v1`；读到的内容只留在浏览器里。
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

`npm run dev` 和 `npm run build` 会自动生成缺失的索引文件，索引的 SDE release 比线上最新版旧、或生成脚本改过时也会重新生成；开发服务器运行期间更新了代码，也会自动重新生成并刷新页面（需要联网；离线时只提示索引可能过期，设置 `SDE_INDEX_NO_REFRESH=1` 可跳过过期检查）。物品页如果出现 JSON 解析错误或缺标签，通常是索引过旧：重新运行 `npm run sde:index`。`public/sde/lists.json` 存放各工具从 SDE 挑选物品用的清单（采矿 / 采气舰船、采矿植入体、反应改装件、矿石 / 冰 / 月矿组分类），代码里写死的清单只在它缺失时作后备。

系内地图和副本地图的清晰模型要先打包：`npm run map:models` 从游戏客户端下载约 900 MB，输出到 `public/map-models/`（约 475 MB，不提交）。副本里有哪些摆放物读 `public/sde/` 里的房间文件，所以先生成索引。不跑也能开发，地图会改用低精度的模型。`MODEL_CACHE_DIR=.tmp-build/model-cache` 可以和模型预览共用下载过的文件。

总览编辑器的 NEW 标记按大版本起算，基准清单提交在仓库里（`src/modules/overview/domain/knownGroups.json`）。游戏出新的大版本后，用上线前最后一个 SDE 的 build 更新一次：`node scripts/update-overview-known-groups.mjs <build> "<版本名>" <上线日期>`，旧 SDE 从 EVE Ref 的存档读取。

改了过门选路后，用 `node scripts/check-esi-routes.mjs` 和 ESI 的官方路线接口核对跳数与安全偏好（手动运行，要联网，不进 CI）。

### 启动开发服务器

```sh
npm run dev
```

`npm run dev` 和 `npm run build` 会先把装配引擎数据复制到 `public/esf/`（`npm run esf:data`）。

#### 3D 模型预览

物品浏览器里的“预览”标签，支持全部舰船（三级战略巡洋舰可以换子系统）、子系统、涂装许可证、无人机、铁骑舰载机、扫描探针、可部署设备、母星和玩家建筑、星门和 NPC 空间站，以及炮台、发射器这类装在船身外面的装备，和有弹体的导弹、炸弹（装备和弹药的背景是客户端里展示装备的网格地面）。打开就下载，画面正中显示当前文件和全部文件的进度。

残骸、Disrupted Gate 和 NPC（分类 11）也有预览。有残骸的舰船和建筑，左下角的按钮在原地换成残骸，再按一次换回来。哪件物品对应哪个残骸读自客户端的 `staticdata/types.fsdbinary`，读不到时沿用上一份索引里的，不按名字猜。残骸的烧痕、破洞里的亮度和冬眠者船壳的彩光是近似：着色器没有公开。

正式站要后端启用 `models` 模块才有，部署见[部署文档](deploy/docker/README.md#3d-预览modules-里加-models)。`npm run dev` 时由开发服务器转发文件，不用另外起后端。

星系内地图放大后，空间站、星门和小行星带用客户端里的低精度模型和基础贴图，恒星、行星和卫星是一个球加客户端的贴图（最大 1024 像素）；没下载完、读不到或模型太大时显示图标，天体显示单色的球。选中一个实体就开始下载它的模型和贴图，恒星、虫洞效应、行星和卫星连精细预览的文件一起下载，不等放大或点“预览”，左上角显示下载进度。

“动画”菜单里是模型自带的动画：飞行（一根滑杆：停靠、航速 0% 到 100%、跃迁），形态（战术驱逐舰的三种模式，攻城类舰船的展开，三神裔舰船的攻击，可部署设备的启动，装备的收起、展开、开火和装填），以及航母的机库门。只列出这个模型有的。灯光和特效由 `scripts/model-preview/live.mjs` 按游戏文件里的状态机实时运行；击杀数每加一次，击杀特效放一次。弹道、命中和爆炸不做。

导弹和炸弹像游戏里预览弹药那样竖放在地面上，没有火焰和飞行。圣甲虫突破者座舱、炸弹和重型导弹有完整的模型；巡航导弹、鱼雷和它们的超大型版本用发射器里装着的那一枚，没有藏在发射器里的尾段；其余的客户端里没有找到，用重型导弹的模型按配方里的长度和粗细缩放。

装配界面的圆环中心也显示 3D 舰船：外形跟着已装的子系统和战术驱逐舰的模式变，高槽里的炮台、发射器按槽位装在船身上，可以旋转和缩放。圆环右下角的“3D”按钮开关，默认关，记在本机；打开才下载，下载时圆环正中显示进度。

恒星、虫洞效应、行星和卫星也有精细预览：在物品页的“预览”标签，或在星系内地图选中后点“预览”。行星和卫星每颗不同，物品页只显示一个示例。恒星带镜头光晕，右键拖动把恒星挪开就能看到它跟着变。贴图和参数来自客户端，着色器是按参数自己写的，和游戏里不会完全一样。

`node scripts/model-preview/check.mjs .tmp-build/model-cache --skins --parts` 逐个检查模型、涂装和子系统组合能不能载入，列出失败的和客户端里缺的文件；有失败的退出码是 1。默认的线程数是核数减 2，内存每个线程按 5 GB 分，`--threads=4` 可以改；`--report=文件` 写出每一件的结果摘要，改了特效计算以后用来逐件对比。

哪些物品有模型、用哪几份配方和涂装写在 `model-types.json` 和 `model-recipes.json`，和其他 SDE 索引一起生成（`scripts/modelLists.mjs`）。模型在浏览器里解码（Web Worker，解码库 `@carbonenginejs/runtime` 打开预览时才下载），探照灯、光雾、尾焰、粒子和表面细节按配方画，着色器是自己写的。天体和星系内地图的低精度模型也这样解码，用哪份配方查 SDE 的 `graphics`。行星的贴图原图有 4096 像素，后端去掉用不到的几级再发（预览最大 2048，地图最大 1024）。开发服务器下载的文件缓存在 `.tmp-build/model-cache`（`MODEL_CACHE_DIR` 可改）。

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

在 Alpine 等无法运行 Playwright 自带浏览器的环境（例如 Docker 容器）里，会自动改用系统中的 `/usr/bin/chromium`，此时用 `npx playwright test --project=chromium` 只跑 Chromium；也可以用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定浏览器路径。没有 `DISPLAY` 时自动无头运行，设置 `E2E_HEADLESS=1` 可强制无头。

## 图标

界面图标（市场分组、分类、分组、属性）是 [TurtleTools](https://github.com/SentientTurtle/EVE-TurtleTools)（SentientTurtle/EVE-TurtleTools）提取的游戏图标。仓库只打包站内用到的子集，放在 `public/ui-icons/{iconID}.png`（约 3.6 MB，506 个），并附带索引 `src/core/sde/uiIconIds.json`。没有图标的条目会回退到代表物品的图标。总览编辑器和星系内地图用的 bracket 图标来自同一个压缩包的 `brackets` 目录，放在 `src/shared/ui/brackets/`。星图的图标取自游戏客户端（build 3857798），放在 `src/modules/map/ui/icons/`（罗盘的箭头在 `src/shared/hud/north.png`），手动更新。代理人的种类图标取自同一版客户端，放在 `src/modules/agents/ui/marks/`，手动更新。首页和导航的工具图标也取自同一版客户端，放在 `src/core/modules/toolIcons/`，手动更新。物品图标不打包，见下面的“物品图标服务”。

更新方法：手动从 [icons 发布页](https://github.com/SentientTurtle/EVE-TurtleTools/releases) 下载 `Utility.Icons.zip`（约 49 MB，放在仓库之外），然后运行：

```sh
npm run icons:ui -- 压缩包路径/Utility.Icons.zip
```

授权说明：图标版权归 CCP hf. 所有（© CCP hf. All rights reserved.），依 [EVE 开发者许可协议](https://developers.eveonline.com/license-agreement)使用，不适用本项目的开源许可。

## 物品图标服务

默认物品图标先走后端的图标路由 `https://api.itworks.cc/v1/icons`（`VITE_ICON_SERVICE_BASE`），失败回退独立图标主机名 `https://icons.itworks.cc`（`VITE_ICON_SERVICE_FALLBACK_BASE`），再失败回退官方图片服务（设置在 `.env.production`，`.env.development` 可能不同）。这两个地址现在由同一个后端提供，接口说明见[图标服务文档](server/crates/mod-icons/README.md)。要换成别的服务或关闭（置空）：

- 环境变量（构建时）：`VITE_ICON_SERVICE_BASE`，服务地址，不带结尾斜杠。不设置或为空表示关闭。
- 路径格式：物品图标 `{base}/{typeID}_{size}.png`，蓝图拷贝 `{base}/{typeID}_{size}_bpc.png`；蓝图原版与普通物品路径相同。图标服务支持 32、64、128、256、512、1024（上限与官方图片服务一致）；前端目前只向它请求 32 到 256（没传时默认 64），512 和 1024 走官方服务。渲染图、角色、军团和联盟仍用官方服务。
- 回退：图标加载失败时，`<img>` 会改用官方图片服务（同一 typeID 和 size），每张图只换一次。失败过的地址在本次页面会话内改用备用服务（`VITE_ICON_SERVICE_FALLBACK_BASE`），没有备用或备用也失败过则直接走官方；连续失败 8 次后暂停使用主服务 5 分钟。
- CSP：要把该服务的域名加进 CSP 的 `img-src`。CSP 定义在 `vite.config.ts`（meta 标签），并且要与 `nginx-security.conf` 保持一致，`src/__tests__/csp.spec.ts` 会检查两者是否一致。

## 项目结构

```text
src/
  app/          外壳：入口、路由、工具注册、布局、设置菜单；只通过 manifest.ts 访问各模块
  modules/      每个工具一个目录（agents、appraisal、battle-report、character、dungeon、epoch、fitting、industry、items、
                intel、log-analysis、map、market、mining、overview、pi、rdf、reprocess、starbase、text-editor、wormhole），内含 manifest.ts、routes.ts、
                index.ts（公开接口）、domain/、ui/、i18n/ 和 __tests__/
  shared/       跨模块的界面与工具（价格显示、物品标签、EVE HTML、游戏文字编辑器、流程路径）
  core/         自身没有界面：ESI/SDE/HTTP/后端客户端、数据库、i18n、设置、SSO、事件、模块清单定义、能力层（价格、击杀）
scripts/        SDE 索引与装配数据脚本
e2e/            Playwright 测试
contracts/      后端接口的 OpenAPI 描述
server/         可选的 Rust 后端（workspace：core、api，每个模块一个 crate）
helper/         可选的本地日志 helper（Rust）
deploy/         部署文件（deploy/docker：compose、监控、说明）
```

## 文档索引

| 文档 | 内容 |
|---|---|
| [开发规则](AGENTS.md) | 新增工具的步骤，界面、价格、文案和大量计算的统一做法 |
| [后端部署](deploy/docker/README.md) | 用 Docker Compose 部署后端和网页，以及各后端模块的配置与运维 |
| [图标服务](server/crates/mod-icons/README.md)（[English](server/crates/mod-icons/README.en.md)） | 后端图标接口的地址、风格、尺寸和角标 |
| [日志 helper](helper/README.md)（英文） | 在本机读取游戏日志、交给浏览器的小程序 |
| [工业夹具](src/modules/industry/domain/__tests__/fixtures/industry/README.md) | 用游戏截图核对工业计算的测试数据 |
| [制造手算夹具](src/modules/industry/domain/__tests__/fixtures/manufacturing-hand/README.md) | 改装件和 T2 制造的手算测试数据 |
| [图标生成器来源](server/vendor/turtletools/VENDOR.md)（英文） | 随仓库附带的第三方生成器：版本与更新方法 |

## 特别鸣谢

数据与服务：

- **CCP Games / Fenris Creations**：[ESI](https://developers.eveonline.com/)、静态数据导出（SDE）、官方图片服务，客户端的模型、贴图和特效（3D 预览，后端转发），客户端的虫洞成品图、地标位置和小行星带矿石（星图，生成 SDE 索引时读取），以及官网的海盗入侵和势力战争优势值（星图，后端使用）
- [zKillboard](https://zkillboard.com/)：击杀报告（战报、情报、星图、虫洞）
- [EVE Ref](https://everef.net/)：历史击杀归档、公开合同和市场历史快照（后端使用），公开建筑列表（星图直接读取）
- [EveWho](https://evewho.com/)：军团加入与离开记录、成员名单（角色情报）
- [EVE University Wiki](https://wiki.eveuniversity.org/)：副本的怪、波次和掉落（CC BY-SA 4.0，整理后的数据在 `src/modules/dungeon/data/`；物品页的「获得来源」也用），技能书远程购买的价格规则，以及部分公式与数值的核对来源

代码与素材：

- [EVEShipFit](https://github.com/EVEShipFit)：装配计算引擎 `@eveshipfit/dogma-engine` 与装配数据 `@eveshipfit/sde`，以及 [eveship.fit](https://eveship.fit/) 链接格式
- [EVE-TurtleTools](https://github.com/SentientTurtle/EVE-TurtleTools)（SentientTurtle）：界面图标，以及后端生成物品图标用的生成器（随仓库附带，许可见 `server/vendor/turtletools/LICENSE.md`）
- [go-evepraisal](https://github.com/evepraisal/go-evepraisal)：估价粘贴格式的部分解析规则与测试样例移植自该项目（MIT License, Copyright (c) 2017 Kevin McDonald）
- [Tripwire](https://bitbucket.org/daimian/tripwire)：虫洞工具的固定洞与虫洞来源资料（MIT License）
- [CarbonEngineJS](https://github.com/carbonenginejs/runtime)：读取客户端模型文件的解码库；3D 预览怎样拼模型、读特效参照 [carbonengine/trinity](https://github.com/carbonengine/trinity)（MIT License）
- [pyfa](https://github.com/pyfa-org/Pyfa)：装配计算结果的对照参考
- [TradingView Lightweight Charts™](https://www.tradingview.com/)：价格图表（Apache 2.0；Copyright (c) 2025 TradingView, Inc.）
- [Vue](https://vuejs.org/)、[Vite](https://vite.dev/)、[Naive UI](https://www.naiveui.com/)、[Pinia](https://pinia.vuejs.org/)、[Vue I18n](https://vue-i18n.intlify.dev/)、[Dexie](https://dexie.org/)、[three.js](https://threejs.org/)、[Tabler Icons](https://tabler.io/icons)；后端与小程序使用 [Tokio](https://tokio.rs/) / [axum](https://github.com/tokio-rs/axum) 等 Rust 库

## 版权声明

本项目是爱好者作品，与 CCP hf.（2026 年起品牌名为 Fenris Creations）没有隶属关系，也未获其背书。EVE Online 相关的商标、图片、图标、字体和游戏数据归 CCP 所有，依 [EVE 开发者许可协议](https://developers.eveonline.com/license-agreement)使用，不适用本项目的开源许可。协议要求的声明原文：

> © 2014 CCP hf. All rights reserved. "EVE", "EVE Online", "CCP", and all related logos and images are trademarks or registered trademarks of CCP hf.

本项目自身的代码按 [GPL-3.0-only](LICENSE) 发布（含 `server/` 和 `helper/`）。上面这些 CCP 素材（包括内嵌字体）、`server/vendor/` 和移植代码不在其中，详见 [NOTICE](NOTICE)。构建产物里附带第三方库的许可声明。
