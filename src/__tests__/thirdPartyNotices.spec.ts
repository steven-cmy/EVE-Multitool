import { describe, expect, it } from 'vitest';

import { cargoPackages, formatNotices, npmPackageDir } from '../../scripts/third-party-notices.mjs';

describe('third-party notices', () => {
  it('finds the package directory of a bundled module', () => {
    expect(npmPackageDir('/app/node_modules/vue/dist/vue.js')).toBe('/app/node_modules/vue');
    expect(npmPackageDir('C:\\app\\node_modules\\@vicons\\tabler\\es\\A.js?v=1')).toBe(
      'C:/app/node_modules/@vicons/tabler',
    );
    expect(npmPackageDir('/app/node_modules/a/node_modules/b/index.js')).toBe(
      '/app/node_modules/a/node_modules/b',
    );
    expect(npmPackageDir('/app/src/app/main.ts')).toBeUndefined();
    expect(npmPackageDir('\0plugin-vue:export-helper')).toBeUndefined();
  });

  it('lists each package once, sorted, and says when there is no license file', () => {
    const b = { name: 'b', version: '1.0.0', license: 'MIT', texts: ['MIT text'] };
    const a = { name: 'a', version: '2.0.0', texts: [] };
    const out = formatNotices('Title', [b, a, b]);
    expect(out.indexOf('a@2.0.0')).toBeLessThan(out.indexOf('b@1.0.0'));
    expect(out.match(/b@1\.0\.0/g)).toHaveLength(1);
    expect(out).toContain('MIT text');
    expect(out).toContain('ships no license file');
  });

  it('keeps runtime and build crates, drops dev-only and local ones', () => {
    const dep = (pkg: string, kind: string | null) => ({ pkg, dep_kinds: [{ kind }] });
    const node = (id: string, ...deps: ReturnType<typeof dep>[]) => ({ id, deps });
    const packages = ['app', 'local', 'run', 'build', 'test'].map((id) => ({
      id,
      source: id === 'app' || id === 'local' ? null : 'registry',
    }));
    const nodes = [
      node('app', dep('local', null), dep('build', 'build'), dep('test', 'dev')),
      node('local', dep('run', null)),
      node('run'),
      node('build'),
      node('test'),
    ];
    const kept = cargoPackages({ workspace_members: ['app'], resolve: { nodes }, packages });
    expect(kept.map((p) => p.id).sort()).toEqual(['build', 'run']);
  });
});
