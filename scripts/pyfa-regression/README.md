# PyFa 对拍夹具

`src/modules/fitting/domain/__tests__/pyfa.spec.ts` 拿 PyFa 的计算结果当标准答案，检查装配计算。
这里是生成夹具的脚本。平时跑测试不需要 PyFa，只有重新生成夹具时才需要。

## 夹具里有什么

- `fixtures/pyfa/cases.json`：702 个用例。来源是 zKill 上公开的 234 套损失装配，按我们的用法挑选：
  深渊、虫洞、00 舰队、高安任务和采矿、低安小规模，并且每个功能标签（各类武器、T3C/T3D、旗舰、
  长枪、注电器、反应装甲、增效剂等）都至少有一批。每套装配算 3 次：
  - 一次基准：全 5 技能，模块全部激活，均匀伤害。
  - 两次随机条件：伤害类型、模块状态（含超载和离线）、技能档位、植入体、增效剂副作用、
    无人机数量、T3D 形态、角色安全等级。

  同时记下 PyFa 实际采用的条件和 50 个字段的结果。
- 深渊（突变）装备另挑一批：从价值 10 亿以上的损失里补拉，每种深渊装备至少 4 套。击杀记录里只有
  深渊装备的类型，没有属性，所以由 `pyfa_stats.py` 按种子随机选突变质体和基础装备，每项属性在
  突变范围内随机，写成 EFT 的突变格式；夹具里存的就是这份 EFT，两边读同一份。无人机和货柜里的
  深渊物品不突变。
- `fixtures/pyfa/structures.json`：84 个 Upwell 建筑用例。建筑的损失很少，所以不用击杀记录，而是给 14 种
  建筑各按固定种子随机装 3 套（装备、弹药、改装件、服务模块、Standup 舰载机），每套算一次基准和一次
  随机条件。目前和 PyFa 全部一致，没有登记的差异。
- `fixtures/pyfa/boosts.json`：54 个指挥加成用例。装配取自 `cases.json`，每种标准加成（PyFa 的通用指挥链）
  各一次，另外 30 次由装着指挥脉冲波的装配提供加成，部分再叠几条标准加成，检查同类取最强。
- `fixtures/pyfa/environments.json`：310 个环境影响用例。每种天象、风暴、深渊天气、入侵等（含每个等级）各用
  三艘不同的船算一次，另外 40 次把虫洞天象和标准指挥加成叠在一起。
- `fixtures/pyfa/graphs.json`：126 套装配、378 个场景的伤害图取点（`damageGraph.spec.ts`），横轴有距离、时间、
  目标速度和目标信号半径，目标有预设抗性和另一套装配。下面几处不按万分之一比较，原因写在测试里：
  - 目标装着反应装甲（PyFa 近似计算）或微型跳跃力场发生器（PyFa 给它的信号半径加了叠加惩罚），放宽到 4%。
  - 横轴是目标速度、目标本身不能动、又有停滞效果时不比较：PyFa 恒为 0，我们照常画出曲线。
- `fixtures/pyfa/known.json`：已知的不一致，格式是“用例 → 字段 → 类别”。伤害图的登记也在同一文件里，
  键是 `graph:<序号>:<攻击方用例>`，字段是 `<横轴>:<指标>:<取点>`，按“用例 + 取点”逐条登记。类别分三种：
  - 我们还没修的差距，例如 `security-status`（界面还没有安全等级输入）。
  - PyFa 自己不准、按引擎为准的地方，以 `pyfa-` 开头：`pyfa-rah-approx`（反应装甲近似）、
    `pyfa-rounding`（CPU / 能量小数）、`pyfa-cargo-drones`（导入时把货柜里的无人机放进无人机舱）、
    `pyfa-agility-chain`（黑洞的惯性倍率在 SDE 里是相乘，PyFa 把它和改装件的百分比排在一条惩罚链里，
    同一个天象的速度倍率却没有这样做）、`pyfa-resource-rounding`（CPU / 能量输出和用量按游戏规则
    逐个属性四舍五入到两位小数，PyFa 没有按同样方式取整）、`pyfa-sde-decimal`（PyFa 使用 SDE f32
    直接转浮点的结果，和 SDE 记录的十进制数值在 .xx5 取整边界上不同）、`pyfa-skill-order`（技能修改器
    先于植入体、改装件和装备处理）、`pyfa-cycle-rounding`（未受惩罚的百分比修改器在 PyFa 中保留浮点误差，
    循环时间算成 5999.999… ms 后被截断，而精确的 6000 ms 会改变电容模拟结果；靠近平衡点时稳定百分比
    可能相差几个百分点）。
  - `sde-version`：测试用的 SDE 比 PyFa 生成答案时的数据新，差异来自新旧 SDE 的数据变化，
    不是两边计算不一致。目前是 PyFa 的数据版本 3798390 和测试用的 3857798 之间的差异；
    PyFa 更新数据并重新生成夹具后，要重新检查并清空这一类别。

只存 PyFa 算出的数字，不包含 PyFa 的代码。

## 测试怎么判断

逐字段比较，相对误差在万分之一以内算一致。

- 出现没登记的不一致，测试失败。
- 登记过的不一致消失了，测试也失败，提醒删掉那条登记。

修完一类差距后运行：

```
PYFA_UPDATE=1 npx vitest run pyfa
```

它会重写 `known.json`。看一眼 diff：应该只少了刚修的那一类。

## 重新生成

需要 [uv](https://docs.astral.sh/uv/) 和 PyFa 源码（放在仓库外）：

```
git clone --depth 1 https://github.com/pyfa-org/Pyfa.git <PyFa 目录>
cd <PyFa 目录>
uv sync --no-default-groups
uv run --no-default-groups python db_update.py   # 用它自带的 staticdata 生成 eve.db
```

然后在仓库根目录运行：

```
node scripts/pyfa-regression/generate.mjs pull  <缓存目录>
node scripts/pyfa-regression/generate.mjs build <PyFa 目录> <缓存目录>
node scripts/pyfa-regression/generate.mjs structures <PyFa 目录> <缓存目录>
node scripts/pyfa-regression/generate.mjs boosts <PyFa 目录> <缓存目录>
node scripts/pyfa-regression/generate.mjs environments <PyFa 目录> <缓存目录>
node scripts/pyfa-regression/generate.mjs graphs <PyFa 目录> <缓存目录>
```

- `pull` 从 zKill 的文档接口拉损失记录并缓存。请求一个接一个发，间隔 1.5 秒，遇到 429 会按
  Retry-After 等待；已缓存的不会重复请求。
- `build` 挑装配、调 PyFa 算答案，然后写出 `cases.json`。之后要用 `PYFA_UPDATE=1` 重写 `known.json`。
- `structures` 写出 `structures.json`，不需要先 `pull`，但需要 `public/sde` 里的装配索引。
- `boosts`、`environments` 写出同名的 JSON，用的是已有的 `cases.json`，不需要先 `pull`。

### 数据版本

PyFa 的数据版本记在 `cases.json` 的 `pyfaSde` 里，目前是 3798390（PyFa 的答案没有变，所以这个数
保持不变）。测试用的 devDependency `@eveshipfit/sde-pyfa` 指向 `@eveshipfit/sde@16.3857798.4`，
比 PyFa 的数据新，这样测试同时使用网站当前的 SDE。新旧数据造成的差异逐条登记在 `known.json` 的
`sde-version` 类别里。

PyFa 换了数据版本以后，要把 `@eveshipfit/sde-pyfa` 指向对应版本，按上面的步骤重新生成全部夹具
（`build` / `structures` / `boosts` / `environments` / `graphs`，必要时重新 `pull`），再清空
`known.json` 里的 `sde-version` 条目，重新检查剩余的不一致。清空 `sde-version` 时，伤害图的条目
（`graph:` 开头）要手动处理：`PYFA_UPDATE=1` 只重写 PyFa 用例，并原样保留伤害图的登记。
