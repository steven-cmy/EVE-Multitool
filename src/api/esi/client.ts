import { Configuration, MarketApi, UniverseApi } from 'eve-esi-client-ts';
import { axiosInstance } from './esi';

/**
 * 唯一的兼容日期。
 * T9 升级 eve-esi-client-ts 到 1.1.43 后会改成 '2026-11-19'。
 *
 * 各接口的 `GetXxxXCompatibilityDateEnum` 都是 `{'2026-07-21'}` 这样的字面量联合类型，
 * 所以这个字符串常量可以直接传给它们，不需要断言。
 */
export const COMPAT_DATE = '2026-07-21' as const;

export const TENANT = 'tranquility' as const;

const config = new Configuration();

export const universeApi = new UniverseApi(config, undefined, axiosInstance);
export const marketApi = new MarketApi(config, undefined, axiosInstance);
