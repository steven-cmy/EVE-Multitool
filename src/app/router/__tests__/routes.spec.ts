// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import router from '@/app/router';

/**
 * 路由安全网：重构目录时 URL、路由名不能变，且每个路由的懒加载组件都要能解析出来。
 * 路由表快照里的路径与名字就是对外承诺（书签、深链接、分享链接）。
 */
const records = router.getRoutes();

describe('路由表', () => {
  it('路径与名字保持不变', () => {
    const table = records.map((r) => `${r.path} -> ${String(r.name ?? '')}`).sort();
    expect(table).toMatchSnapshot();
  });

  it('路由名不重复', () => {
    const names = records.map((r) => r.name).filter((n) => n !== undefined);
    expect(new Set(names).size).toBe(names.length);
  });

  // 纯重定向或只有子路由的记录没有组件，不在这里检查
  const withComponents = records.filter((r) => Object.keys(r.components ?? {}).length > 0);

  it.each(withComponents.map((r) => [String(r.name ?? r.path), r] as const))(
    '%s 的组件能解析',
    async (_name, record) => {
      for (const loader of Object.values(record.components ?? {})) {
        const mod =
          typeof loader === 'function'
            ? await (loader as () => Promise<{ default?: unknown }>)()
            : { default: loader };
        expect((mod as { default?: unknown }).default ?? mod).toBeTruthy();
      }
    },
    60_000,
  );
});
