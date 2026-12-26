/**
 * 装配界面用到的游戏客户端贴图，原样放在 clientArt/，文件名就是客户端里的文件名
 * （客户端 build 3857798）：
 * - `fittingbase`、`fittingbase_basecircle`、`warninggroup`、`filtericondrones`、`stationserviceslot`：`res:/ui/texture/classes/fitting/`
 * - 全部分组 / 取消分组 `73_16_252` / `73_16_251`、组号 `73_16_177`–`184`：`res:/ui/texture/icons/`
 * - 属性图标：`res:/ui/texture/classes/fitting/statsicons/`
 * - 空槽图标 `8_64_9`（低）、`8_64_10`（中）、`8_64_11`（高）、`68_64_1`（改装件）、`76_64_4`（子系统）：
 *   `res:/ui/texture/icons/`
 */
const files = import.meta.glob<string>('./clientArt/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const clientArtUrl = (name: string): string => files[`./clientArt/${name}.png`] ?? '';
