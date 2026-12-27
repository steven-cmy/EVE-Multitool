import { ref } from 'vue';
import { loadSettings } from './settings';

/** “重要名称”是否显示英文。i18n 和 `LanguageStore` 都要读，单独放；修改只走 `LanguageStore` */
export const englishNames = ref(loadSettings().englishNames);
