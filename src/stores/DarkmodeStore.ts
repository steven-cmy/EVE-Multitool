import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

const THEME_KEY = 'theme';

export const useDarkmodeStore = defineStore('DarkmodeStore', () => {
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  // 系统主题只能反映「浏览器偏好」，不能覆盖用户手动选过的主题
  const BrowserDarkmode = ref(mediaQuery.matches);
  // 用 localStorage：之前用 sessionStorage，关掉标签页偏好就丢了
  const PreferedMode = ref(localStorage.getItem(THEME_KEY));

  const Theme = computed(() => PreferedMode.value ?? (BrowserDarkmode.value ? 'dark' : 'light'));

  const isDarkmode = (theme: string = Theme.value) => theme === 'dark';

  function toggleDarkmode() {
    const targetTheme = isDarkmode() ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, targetTheme);
    PreferedMode.value = targetTheme;
  }

  function setMode(mode: 'light' | 'dark') {
    localStorage.setItem(THEME_KEY, mode);
    PreferedMode.value = mode;
  }

  mediaQuery.addEventListener('change', (event) => {
    // 只更新系统偏好的镜像，用户手动选过的主题不受影响
    BrowserDarkmode.value = event.matches;
  });

  return { Theme, isDarkmode, toggleDarkmode, setMode };
});
