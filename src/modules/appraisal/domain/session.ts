/**
 * 估价页的输入与模式存在 sessionStorage：点进物品详情再回来能恢复，关闭标签页即清除。
 * 结果不单独存，恢复时按上次点估价时的文本重新估价（价格走现有缓存）；只输入过没估价的不自动估。
 */
const KEY = 'appraisal-session';

export type AppraisalMode = 'exact' | 'quick';

export interface AppraisalSession {
  text: string;
  mode: AppraisalMode;
  /** 上次点估价时的文本；没估过为空 */
  submitted: string;
}

const EMPTY: AppraisalSession = { text: '', mode: 'exact', submitted: '' };

export function saveAppraisalSession(session: AppraisalSession): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // 忽略存储失败
  }
}

export function loadAppraisalSession(): AppraisalSession {
  try {
    const parsed = JSON.parse(
      sessionStorage.getItem(KEY) ?? 'null',
    ) as Partial<AppraisalSession> | null;
    return {
      text: typeof parsed?.text === 'string' ? parsed.text : EMPTY.text,
      mode: parsed?.mode === 'quick' ? 'quick' : EMPTY.mode,
      submitted: typeof parsed?.submitted === 'string' ? parsed.submitted : EMPTY.submitted,
    };
  } catch {
    return { ...EMPTY };
  }
}
