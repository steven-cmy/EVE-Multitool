/**
 * 估价页的输入与模式存在 sessionStorage：点进物品详情再回来能恢复，关闭标签页即清除。
 * 结果不单独存，恢复时按同样的输入重新估价（价格走现有缓存）。
 */
const KEY = 'appraisal-session';

export type AppraisalMode = 'exact' | 'quick';

export interface AppraisalSession {
  text: string;
  mode: AppraisalMode;
}

const EMPTY: AppraisalSession = { text: '', mode: 'exact' };

export function saveAppraisalSession(session: AppraisalSession): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // 忽略存储失败
  }
}

export function loadAppraisalSession(): AppraisalSession {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<AppraisalSession> | null;
    return {
      text: typeof parsed?.text === 'string' ? parsed.text : EMPTY.text,
      mode: parsed?.mode === 'quick' ? 'quick' : EMPTY.mode,
    };
  } catch {
    return { ...EMPTY };
  }
}
