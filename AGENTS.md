# 开发规则

给参与开发的人和编程助手看。安装、启动、构建、测试的命令和目录结构见 [README](README.md)。

## 新增工具

1. 新建 `src/modules/<tool>/`：`domain/`（逻辑）、`ui/`（页面与组件）、`i18n/<语言>.json`（文案）。其他模块只能通过它的 `index.ts` 引用它。
2. 在 `src/modules/<tool>/manifest.ts` 里描述工具（`defineModule`：路由、导航入口、可选的物品页标签和 `setup`），并加到 `src/app/modules.ts`。把模块加进 `src/__tests__/architecture.spec.ts` 的 `MODULE_RANK`；向上引用或跨模块引用会让该测试失败。
3. 导航栏和首页由各清单的 `nav` 生成（`src/app/registry.ts`）。`icon` 用游戏客户端的界面图标：把单色 PNG 原样放进 `src/core/modules/toolIcons/`，在 `toolIcons.ts` 里登记名称，不能和别的工具重复，不要用物品图标；数据来源有变化时同步关于页（`src/app/ui/AboutView.vue`）。
4. 每个语言文件都要加文案：公共的在 `src/core/i18n/<语言>.json`，工具自己的在 `src/modules/<tool>/i18n/<语言>.json`。语言按需加载；单元测试检查各语言的 key 是否一致。
   界面文案规则（各语言相同）：
   - 先说清楚，再求短。直接写结论和要做的事，不用口语、客套和套话，不写实现细节；界面上已经看得出来的不重复。
   - 数据来源和时效、计算假设和没计入的部分、不可撤销的操作、权限与隐私必须写明；版权声明用原文，不改写。
   - 用词顺序：官方字段（SDE、客户端）→ 官方稿件的说法 → 该语言玩家社区的通用说法；仍拿不准先问维护者。没有官方译名的用原文，不自己翻译。
   - 同一个东西全站只用一个词，例如中文用击毁报告、蓝图拷贝、太空舱、植入体、中介费、零安、后端。
5. 所有表格、列表、提示中出现的物品名都必须使用 `TypeLabel`（`src/shared/type/TypeLabel.vue`），它会链接到物品详情页（`/type/:typeid`，路由名 `types-showinfo`）。属性：`typeId`、`name`（沿用现有的多语言名称）、`icon`（默认显示图标）、`link`（默认链接）。没有详情页的条目（typeId ≤ 0，如部分 NPC 条目）自动退化为纯文本。只有在已经可点击的元素（按钮、可选中的行）内才可不加链接。挂载这类组件的测试需要提供带 `types-showinfo` 路由的 router。
6. 凡是用到市场价格的工具，都必须使用全站统一的价格口径（买单/卖单 × 最优价/5% 价）：用 `usePriceBasis(storageKey, 默认值)`（`src/shared/market/usePriceBasis.ts`，每个工具各用一个存储键）保存口径，用 `PriceBasisPicker`（`src/shared/market/PriceBasisPicker.vue`，`sides` 属性可限制可选的买/卖）让用户切换，用 `basisPrice(stats, basis)`（`src/shared/market/priceBasis.ts`）取价，不要自己写取价逻辑。5% 价只在 `src/core/capabilities/prices/stats.ts` 里计算，请求仍走现有的限流与缓存层。界面上要在数字旁写明口径；涉及两个价格时（如市场分析的中心对比：起点买入、终点卖出）各用一个口径。旧的存储值 `buyPercentile` / `sellPercentile` 仍可识别。
7. 物品详情页的标签由各模块在清单的 `typeTabs` 里登记（`src/core/modules/typeTabs.ts`）：每个标签一个组件文件，加一项登记和一个轻量的 `supported` 判断（只能用内存数据或体积很小的索引；不支持的物品不得显示该标签）。标签内容点开才挂载，数据要在标签组件里请求。物品关系（需要某技能的物品、弹药、标签标记）来自 `npm run sde:index` 生成的 `public/sde/type-relations.json` 和 `type-flags.json`（决定标签是否显示）。变种家族、元组名称、蓝图有没有原版和拷贝的依据在 `type-variations.json`（`src/core/sde/variations.ts`）；按 T1、势力、T2 等分组时用 `groupByMeta`（`src/core/sde/metaGroups.ts`），名称取其中的官方名，不要另写顺序和译名。
8. 其它页面想带着物品打开工业工具，用 `industryImportLocation`（`src/modules/industry/domain/importLink.ts`）：`/industry?type=<产物 typeID>&activity=manufacturing|invention[&me=0-10][&te=0-20][&runs=N][&bpc=1]`（`bpc=1` 表示蓝图副本，流程上限取传入的 runs，发明工具的“送去制造”用它）。`type` 永远是产物，不是蓝图。其它活动用 `src/modules/industry/domain/jobs/<活动>/entry.ts` 里的入口函数（`researchLocation`、`copyingLocation`、`inventionLocation`、`reverseLocation`、`reactionLocation`）打开，它们现在返回 `/industry?activity=research|copying|invention|reverse|reaction&blueprint=…`（活动解析与标签切换在 `src/modules/industry/domain/activities.ts`，各活动面板在 `src/modules/industry/ui/Activities/`）。
9. 所有 ISK 金额都必须用 `PriceText`（`src/shared/price/PriceText.vue`）按会计格式显示：模板里写 `<PriceText :value="price" />`，表格 `render` 里写 `h(PriceText, { value })`（该列加 `align: 'right'`）。`ISK` 前缀靠左、数值靠右，固定两位小数；千分位和小数点随界面语言（`Intl.NumberFormat`，强制分组，所以西班牙语四位数也分组）；空值或非有限数显示 `—`；负数保留前置负号。前缀和千分位符号用 CSS 绘制（`user-select: none`，不在 DOM 文本里），因此复制价格得到的是纯数值，例如 `1234567.89`。属性：`compact`（M/B 紧凑写法，仅用于空间极紧处，如装配窗口的价格按钮）、`inline`（用在句子中间）、`currency`（传空字符串则不显示前缀）。价格列要留足宽度（约 170px）。放不下组件的纯文本场合（`title`、图表标签、拼接字符串）用 `src/shared/price/format.ts` 的 `formatPrice(value, locale)`，非价格的数量/体积用 `formatQuantity`。不要自己对价格调用 `toLocaleString` 或 `toFixed`。
    ISK 金额的输入框都必须用 `IskInput`（`src/shared/price/IskInput.vue`）：`<IskInput v-model:value="price" />`，不要用 `n-input-number`，也不要在标签里再写“（ISK）”。框内左侧显示 ISK，数字按界面语言加千分位，认各语言的简写（`1.5b`、`200 mil`、`5万`、`1,5 Mrd`、`20 млн`），输入时显示换算后的完整数字；看不懂的输入标红，不改原来的值。默认在失去焦点或回车时交出数值；带“确定”按钮的小表单加 `live`（逐键交出，看不懂时为 `null`），用 `@invalid` 可以在看不懂时禁用保存。其他属性：`min`（默认 0）、`max`、`precision`（默认 2）、`size`、`clearable`、`label`（外面没有 label 时的读屏名称）。粘贴文本里的金额用 `src/shared/price/parseIsk.ts` 的 `parseIsk(text, locale)` 读取，新增简写也加在那里。
10. 改动后要重算的数字和表格，全站用同一套显示（`src/shared/settled/`）：旧结果留在原位变淡，上面叠转圈，不写“正在计算”；0.2 秒内算完的不显示转圈，出现和消失都不能让页面移位。
    - 单个数字：外层加 `busy-values`，在算时再加 `is-busy`；每个数字的元素加 `busy-num`，数字本身要包一层标签（`PriceText` 或 `<span>`）。
    - 表格、图、清单：用 `<BusyArea :busy="…">` 包住，每块一个大转圈，不要逐格转。
    - 一次计算超过约 0.1 秒的，用 `useSettled({ 结果 }, { initial, steps, lazy, hold })` 分段算，页面不会卡住：算完前看到的是上一次的整套结果，连着改只算最后一次。每一项都是一个 `computed`，单项很久的要再拆开放进 `steps`；`hold` 用来在重新取价格时先不换结果。返回的 `busy` 接到上面两种显示。例子见 `src/modules/industry/store/usePlan.ts`。
11. 官方名称（物品、分组、星系、天体、势力、技能等专有名称）和界面文字分开取语言：设置里的“重要名称”可以让官方名称显示英文，界面文字不变。
    - 名称：`pickLocale(names, langStore.getNameLang())`；搜索行用 `searchRowName`、`systemRowName`，语言也传 `getNameLang()`。属性名、效果名、描述、加成说明、单位不算，用 `pickText(text, langStore.getShortLocale())`；数字、日期的格式也用界面语言。一个文件里两种都要时，变量名用 `lang`（名称）和 `uiLang`（界面）。
    - 不要把取好的名称存成字符串留着用，存 ID 或多语言对象，显示时再取，否则切换设置后还是旧的语言。
    - 拼出来的名称（例如行星名）各语言都拼一份，做成多语言对象再 `pickLocale`。写在 i18n 文案里的官方名称（整条或句子里的一段）放进核心文案的 `official`，各语言的文案里写 `@.official:{'official.<key>'}` 引用它，其余照常用 `t`。
    - 悬停显示原文是全站统一的（`src/shared/names/OriginalNameTip.vue`，放在 App 里），按上面取名称就有，不用自己加，也不要为它改掉原有的提示。只有图标的地方把名称写进 `title` 或 `alt`；画在 canvas 上的用 `setDrawnText` 报出文字和位置；不是 naive-ui 的浮层加 `data-popup`，原文提示会避开它。元素自己的弹窗里已经写了原文的（例如装配页的 `ItemTooltip`），在元素上加 `data-own-names`，就不会再弹一个。
    - 选项里有官方名称的 `n-select filterable` 加 `:filter="filterByName"`（`src/shared/names/filterByName.ts`），输入原文或英文都能找到；远程搜索的要自己支持两种。
12. 地点、玩家和外部链接全站各用一个组件：
    - 显示名称时默认带链接：物品和舰船用 `TypeLabel`（第 5 条），地点、玩家用下面两个组件。只有放在按钮、下拉选项、表单标签里，或者点名称已经有别的作用时才用纯文字。
    - 只列星系的地方（击杀、战报、设施）用 `<LocationLink star-map :system-id="…" />`，点开在星图里选中这个星系。
    - 空间站、玩家建筑、天体的名字用 `LocationLink`（`src/shared/location/LocationLink.vue`）：点开是星系内地图里的对应实体，右键可以设为游戏目的地；玩家建筑打开所在星系。放在可点击的行里不用另外拦截点击。
    - 角色、军团、联盟的名字用 `EntityLink`（`src/shared/entity/EntityLink.vue`），链接到情报工具；玩家的名字用 ESI 原名，NPC 军团和势力自动显示官方译名。只要文字时用 `npcEntityName(id, langStore.getNameLang()) ?? ESI 名称`。
    - NPC 空间站名用 `stationName(id, langStore.getNameLang())`（`src/core/sde/npcNames.ts`），显示一批之前先调 `loadStationNames(ids)`；不要直接用 ESI 的站名，它只有英文。
    - 操作后才出现的结果说明不能挤动页面：放在按钮的弹窗里，或用 `FloatingNotice`（`src/shared/ui/FloatingNotice.vue`）浮在页面底部。
    - 玩家写的文字（标题、简介）里的网址：纯文字用 `LinkedText`，已有网址用 `OutboundLink`（都在 `src/shared/link/`），网址先经过 `outboundHref`，只放行 http 和 https。
    - 全站的外链（包括自己写的 zKillboard、GitHub 等）打开前都弹窗写出真实网址，用户可以信任某个域名不再提醒。`<a href>` 由 `OutboundDialog` 统一拦截，照常写就行；脚本里打开外部网址用 `openOutbound`（`src/shared/link/outbound.ts`），不要直接 `window.open`。
    - 把物品送去估价时，蓝图副本要在 `items:appraise` 里带 `copy`（流程数、材料效率），否则会按原版估。
13. 登录和授权只有一个入口：标题栏的账号按钮。功能旁边不放登录按钮、授权链接和权限说明，需要授权时在账号按钮下弹出说明（`src/app/ui/AuthPopdown.vue`），用途、权限和登录按钮都写在那里。
    - 点了才需要授权的功能：先调 `useAuth().ensure({ scopes, reason })`（`src/core/sso/authPrompt.ts`），返回 `false` 就停下，说明已经弹出。ESI 返回登录失效或缺权限（`isAuthError`）时，用 `askAuth({ …, refused: true })` 要求重新授权。
    - 没授权就没有内容的地方：放 `AuthHint`（`src/shared/auth/AuthHint.vue`），只显示“需要登录”“需要授权”或“登录已失效”，点了才弹；权限齐全时不显示。看不出是哪个功能时加 `label`。页面加载时不要自动弹。
    - `scopes` 写这个功能要用的全部权限，已有的会自动保留；`reason` 用一句话写清读什么、做什么用，不授权也能用的要写明。给某个角色授权时传 `characterId`，弹层会写出角色名。
    - 能接着做的操作传 `resume: { action, payload }`，并用 `useAuthResume(action, run)` 接收，授权回来后自动完成。
14. 站内链接打开后，后退要回到点击前的页面和状态：
    - 站内链接在当前标签页打开，用 `router.push` 或 `RouterLink`，不用 `_blank`。打开内容时不能用 `replace`，路由的跳转也不能写 `replace: true`，否则来源页的记录会被顶掉；`replace` 只用来改写当前页的地址（筛选、标签）。
    - 没写进地址的页面状态（标签、筛选、排序、展开、打开的弹窗）用 `keepOnBack('<工具>.<名称>', 状态)`（`src/shared/back/pageMemory.ts`）登记，写在 `ref` 后面、用到它的 `watch` 前面；跟着物品或角色走的把 ID 写进键。
    - 滚动位置自动记下和放回（`src/shared/back/scroll.ts`），不用自己写。自己管位置的列表加 `data-own-scroll`。
