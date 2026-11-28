import { createCachedAxios } from '../cachedAxios';

export const axiosInstance = createCachedAxios({
  table: 'EVETycoon',
  freshness: 'expires',
  langAware: false,
  etag: false,
});

const baseUrl = import.meta.env.VITE_EVETYCOON_API_ENDPOINT;
const version = 'v1';
export const endpoint = `${baseUrl}/${version}`;
