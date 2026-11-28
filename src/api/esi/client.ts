import { Configuration, IndustryApi, MarketApi } from 'eve-esi-client-ts';
import { axiosInstance } from './esi';

/**
 * 唯一的兼容日期（对应当前安装的 eve-esi-client-ts 的 ESI 规范版本）。
 *
 * 各接口的 `GetXxxXCompatibilityDateEnum` 都是 `{'2026-11-19'}` 这样的字面量联合类型，
 * 所以这个字符串常量可以直接传给它们，不需要断言。
 *
 * 升级 eve-esi-client-ts 时先看 node_modules/eve-esi-client-ts/ESI_VERSION 再改这里。
 */
export const COMPAT_DATE = '2026-11-19' as const;

export const TENANT = 'tranquility' as const;

const config = new Configuration();

export const marketApi = new MarketApi(config, undefined, axiosInstance);

export const industryApi = new IndustryApi(config, undefined, axiosInstance);
