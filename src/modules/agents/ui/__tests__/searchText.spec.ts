import { effectScope, nextTick, ref } from 'vue';
import { expect, it, vi } from 'vitest';
import { useSearchText } from '../useSearchText';

const loadEnglishNames = vi.hoisted(() => vi.fn(async () => new Map<number, string>()));
vi.mock('../../domain/load', () => ({ loadEnglishNames }));
vi.mock('@/shared/location/useSystems', () => ({ useSystems: () => ({ systemName: () => '' }) }));

it('开始搜索才下载英文名，界面是英文时不下载', async () => {
  const lang = ref('zh');
  const searching = ref(false);
  const scope = effectScope();
  scope.run(() =>
    useSearchText(
      () => undefined,
      () => lang.value,
      () => searching.value,
    ),
  );
  expect(loadEnglishNames).not.toHaveBeenCalled();
  lang.value = 'en';
  searching.value = true;
  await nextTick();
  expect(loadEnglishNames).not.toHaveBeenCalled();
  lang.value = 'zh';
  await nextTick();
  expect(loadEnglishNames).toHaveBeenCalledOnce();
  scope.stop();
});
