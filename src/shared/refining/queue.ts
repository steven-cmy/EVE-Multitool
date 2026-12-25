/** 从别的页面把一批矿带到精炼页；只放 sessionStorage，取一次就没了 */
const KEY = 'refining-pending';

export interface RefiningLine {
  name: string;
  quantity: number;
}

export function sendToRefining(lines: readonly RefiningLine[]): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(lines));
  } catch {
    // 存不下就只打开页面
  }
}

export function takeRefining(): RefiningLine[] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    sessionStorage.removeItem(KEY);
    return Array.isArray(parsed)
      ? parsed.filter((line): line is RefiningLine => !!line && typeof line.name === 'string' && line.quantity > 0)
      : [];
  } catch {
    return [];
  }
}
