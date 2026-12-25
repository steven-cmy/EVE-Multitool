import type { Plugin } from 'vite';

export function modelPreviewPlugin(): Plugin;
export function modelPreviewGuard(): Plugin;
export function previewModules(ids: string[]): string[];
