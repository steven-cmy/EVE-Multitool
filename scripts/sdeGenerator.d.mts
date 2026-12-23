export function generatorFiles(entry?: string): string[];
export function generatorHash(files?: string[]): string;
export function generatorOutdated(dir: string): boolean;
export function writeGeneratorStamp(dir: string, hash: string): void;
