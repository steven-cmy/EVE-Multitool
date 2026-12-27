/**
 * 装配界面用到的游戏客户端贴图，原样放在 clientArt/，文件名就是客户端里的文件名
 * （客户端 build 3857798）：
 * - `fittingbase`、`fittingbase_basecircle`、`warninggroup`、`filtericondrones`、`stationserviceslot`：`res:/ui/texture/classes/fitting/`
 * - 全部分组 / 取消分组 `73_16_252` / `73_16_251`、组号 `73_16_177`–`184`：`res:/ui/texture/icons/`
 * - 各舱：`ships`（货柜）、`dronebay`、`augmentations`（植入体）：`res:/ui/texture/windowicons/`；
 *   `fighterbay`、`boosterhold`：`res:/ui/texture/eveicon/category_icons/` 下的 fighter_bay_32px、booster_hold_32px
 * - 属性图标：`res:/ui/texture/classes/fitting/statsicons/`
 * - 空槽图标 `81_64_5`（低）、`81_64_6`（中）、`81_64_7`（高）、`81_64_8`（改装件），
 *   子系统 `81_64_13`（推进）、`81_64_12`（攻击）、`81_64_10`（防御）、`81_64_11`（核心）：`res:/ui/texture/icons/`
 * - 战术驱逐舰模式 `defence`、`target`、`speed`：`res:/ui/texture/icons/`；
 *   按钮底和高亮 `utilbtnbaseandshadow`、`utilbtnglow`：`res:/ui/texture/classes/shipui/`
 * - 槽位组记号 `radialmenu_high` / `med` / `low`：`res:/ui/texture/classes/radialmenu/fitting/` 下的 high、med、low
 */
const files = import.meta.glob<string>('./clientArt/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const clientArtUrl = (name: string): string => files[`./clientArt/${name}.png`] ?? '';
