export const FACTION_SIGNS: Record<number, { logo: string; banner?: string } | undefined>;
export function bannerPath(name: string): string;
export const GATE_SIGNS: string[];
export const SIGN_FILES: Record<string, string[]>;
export function packSign(
  files: readonly string[],
  read: (name: string) => Promise<Uint8Array | undefined>,
): Promise<{ body: Uint8Array; kind: 'raw' | 'png'; width?: number; height?: number } | undefined>;
