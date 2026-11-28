/**
 * 五个 NPC 交易中心。
 *
 * 空间站 → 星系 → 星域的对应关系已于 2026-11-28 用 SDE 核对：
 * `npcStations/<id>.json` 的 `solarSystemID` + `mapSolarSystems/<id>.json` 的 `regionID`。
 */
export interface TradeHub {
  key: string;
  stationId: number;
  systemId: number;
  regionId: number;
  /** npcStations 没有名称字段，这里保留英文站名用于兜底/日志 */
  nameEn: string;
}

export const TRADE_HUBS: TradeHub[] = [
  {
    key: 'jita',
    stationId: 60003760,
    systemId: 30000142,
    regionId: 10000002,
    nameEn: 'Jita IV - Moon 4 - Caldari Navy Assembly Plant',
  },
  {
    key: 'amarr',
    stationId: 60008494,
    systemId: 30002187,
    regionId: 10000043,
    nameEn: 'Amarr VIII (Oris) - Emperor Family Academy',
  },
  {
    key: 'dodixie',
    stationId: 60011866,
    systemId: 30002659,
    regionId: 10000032,
    nameEn: 'Dodixie IX - Moon 20 - Federation Navy Assembly Plant',
  },
  {
    key: 'rens',
    stationId: 60004588,
    systemId: 30002510,
    regionId: 10000030,
    nameEn: 'Rens VI - Moon 8 - Brutor Tribe Treasury',
  },
  {
    key: 'hek',
    stationId: 60005686,
    systemId: 30002053,
    regionId: 10000042,
    nameEn: 'Hek VIII - Moon 12 - Boundless Creation Factory',
  },
];

export const DEFAULT_HUB_KEY = 'jita';

export const getTradeHub = (key: string): TradeHub | undefined =>
  TRADE_HUBS.find((hub) => hub.key === key);
