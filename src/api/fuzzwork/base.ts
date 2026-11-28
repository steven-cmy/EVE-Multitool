import { createCachedAxios } from '../cachedAxios';

export const axiosInstance = createCachedAxios({
  table: 'Fuzzwork',
  freshness: 'max-age',
  langAware: false,
  etag: false,
});

export const baseDomain = import.meta.env.VITE_FUZZWORK_DOMAIN || 'fuzzwork.co.uk';
