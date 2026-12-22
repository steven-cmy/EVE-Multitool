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
- `fixtures/pyfa/known.json`：已知的不一致，格式是“用例 → 字段 → 类别”。类别分两种：
  - 我们还没修的差距，例如 `lance-ticks`、`capacitor-model`。
  - PyFa 自己不准、按引擎为准的地方，以 `pyfa-` 开头，例如 `pyfa-rah-approx`、`pyfa-rounding`。

  另有两类是测试条件下不可能出现的组合（`cloak-mwd-speed`、`doomsday-speed`），也登记在这里。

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
```

- `pull` 从 zKill 的文档接口拉损失记录并缓存。请求一个接一个发，间隔 1.5 秒，遇到 429 会按
  Retry-After 等待；已缓存的不会重复请求。
- `build` 挑装配、调 PyFa 算答案，然后写出 `cases.json`。之后要用 `PYFA_UPDATE=1` 重写 `known.json`。

### 数据版本

PyFa 的数据版本记在 `cases.json` 的 `pyfaSde` 里，目前是 3798390。测试用同一版本的 SDE，也就是
devDependency `@eveshipfit/sde-pyfa`（`@eveshipfit/sde@14.3798390.1` 的别名）。

PyFa 换了数据版本以后，要把这个别名指向对应的 `@eveshipfit/sde` 版本再重新生成。否则物品属性
改动会表现为一大片不一致。
