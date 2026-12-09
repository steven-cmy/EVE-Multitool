import { createZkillClient } from './zkill';

export * from './zkill';

/** 全站共用一个客户端，限速与缓存才生效 */
export const zkillClient = createZkillClient();
