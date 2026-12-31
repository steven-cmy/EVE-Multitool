export const TOP: number;
export function checkLayout(data: Buffer, source: { path: string; layout: string }): void;
export function dictRows(data: Buffer, at: number, size: number): Generator<number>;
export function listRows(data: Buffer, at: number, size: number): Generator<number>;
export function textAt(data: Buffer, at: number): string;
