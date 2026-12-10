import { createBackendKillSource } from './backend';
import { createZkillClient } from './zkill';

export * from './zkill';
export { createBackendKillSource, adaptBackendKill, type KillWindowSource } from './backend';

/** 全站共用一个客户端，限速与缓存才生效 */
export const zkillClient = createZkillClient();

/** 战报等取击杀的统一入口：后端数据完整时走后端，否则直连 zKill */
export const killSource = createBackendKillSource(zkillClient);
