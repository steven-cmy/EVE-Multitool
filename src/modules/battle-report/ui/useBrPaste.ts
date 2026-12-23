import { parseKillInput } from '@/modules/battle-report/domain/discover';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';
import { useBrRun } from '@/modules/battle-report/ui/useBrRun';
import { usePasteShortcut } from '@/shared/ui/pasteShortcut';

export type BrPasteDeps = Pick<
  ReturnType<typeof useBrBase>,
  'i18n' | 'mode' | 'killText' | 'extraKills' | 'loading' | 'error' | 'result'
> &
  Pick<ReturnType<typeof useBrRun>, 'onModeChange' | 'run'>;

/** 页面上按 Ctrl+V：剪贴板每一行都是击杀 ID/链接时直接查询（第一个为主，其余追加） */
export function useBrPaste(deps: BrPasteDeps) {
  const { i18n, mode, killText, extraKills, loading, error, result, onModeChange, run } = deps;
  usePasteShortcut(async (clipboard) => {
    if (loading.value) return;
    const lines =
      'text' in clipboard
        ? clipboard.text
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
        : [];
    const ids = lines.map(parseKillInput);
    const [first, ...more] = ids.filter((id): id is number => id !== undefined);
    if (first !== undefined && ids.every((id) => id !== undefined)) {
      onModeChange('kill');
      killText.value = lines[0]!;
      extraKills.value = [...new Set(more)].filter((id) => id !== first);
      await run();
      return;
    }
    // 识别失败：切到击杀输入框让用户手动填；已有其它查询的结果时不打扰
    if (mode.value !== 'kill' && !result.value) onModeChange('kill');
    if (mode.value === 'kill' && lines.length) killText.value = lines.join(' ').slice(0, 200);
    error.value = i18n.t(
      'problem' in clipboard ? `br.paste.${clipboard.problem}` : 'br.paste.failed',
    );
  });
}
