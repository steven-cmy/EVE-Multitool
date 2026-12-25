import { readonly, ref } from 'vue';
import { SETTINGS_KEY, loadSettings, patchSettings } from '@/core/settings/settings';

/**
 * 用户勾选“不再提醒”的域名，和总设置存在一起，只在本机。
 * 按完整主机名（带非默认端口）精确比较，不含子域名；主机名用 `URL.host`，国际化域名是 punycode。
 */
const hosts = ref(loadSettings().trustedHosts);
export const trustedHosts = readonly(hosts);

export const isTrustedHost = (host: string): boolean => hosts.value.includes(host);

const save = (next: string[]) => {
  hosts.value = patchSettings({ trustedHosts: next }).trustedHosts;
};
// 先读一遍存储再改，别的标签页刚加的不会丢
export const trustHost = (host: string): void => save([...loadSettings().trustedHosts, host]);
export const untrustHost = (host: string): void =>
  save(loadSettings().trustedHosts.filter((entry) => entry !== host));

if (typeof window !== 'undefined') {
  // 别的标签页加了或移除了域名
  window.addEventListener('storage', (event) => {
    if (event.key === SETTINGS_KEY || event.key === null) hosts.value = loadSettings().trustedHosts;
  });
}
