import type { Plugin } from 'vite';

export interface NoticePackage {
  name: string;
  version: string;
  license?: string;
  source?: string;
  texts: string[];
}

export interface CargoMetadata {
  workspace_members: string[];
  resolve: {
    nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[];
  };
  packages: { id: string; source: string | null }[];
}

export function npmPackageDir(moduleId: string): string | undefined;
export function formatNotices(title: string, packages: NoticePackage[]): string;
export function noticesPlugin(options?: { extraPackages?: string[] }): {
  main: () => Plugin;
  worker: () => Plugin;
};
export function cargoPackages(metadata: CargoMetadata): CargoMetadata['packages'];
