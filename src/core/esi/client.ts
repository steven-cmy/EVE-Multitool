import { Configuration, IndustryApi, MarketApi } from 'eve-esi-client-ts';
import { axiosInstance } from './esi';

export { COMPAT_DATE, TENANT } from './constants';

const config = new Configuration();

export const marketApi = new MarketApi(config, undefined, axiosInstance);

export const industryApi = new IndustryApi(config, undefined, axiosInstance);
