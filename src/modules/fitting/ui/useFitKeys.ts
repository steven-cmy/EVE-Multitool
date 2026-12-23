import { looksLikeFit } from '@/modules/fitting/domain/importDetect';
import { isTextEditingTarget, usePasteShortcut } from '@/shared/ui/pasteShortcut';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitImport } from '@/modules/fitting/ui/useFitImport';
import { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import { useFitExport } from '@/modules/fitting/ui/useFitExport';

export type FitKeysDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'flash'
  | 'i18n'
  | 'importFormat'
  | 'importText'
  | 'importError'
  | 'showImport'
  | 'hasShip'
  | 'showExport'
> &
  Pick<ReturnType<typeof useFitImport>, 'importFit'> &
  Pick<ReturnType<typeof useFitEdit>, 'hasTextSelection' | 'redoFit' | 'undoFit'> &
  Pick<ReturnType<typeof useFitExport>, 'openExport'>;

export function useFitKeys(deps: FitKeysDeps) {
  const {
    flash,
    i18n,
    importFormat,
    importText,
    importError,
    showImport,
    hasShip,
    showExport,
    importFit,
    hasTextSelection,
    redoFit,
    undoFit,
    openExport,
  } = deps;
  /** Ctrl+V：用自动识别直接导入粘贴的文字；失败时打开导入窗口并提示 */
  const openWithNotice = (notice: string) => {
    importError.value = notice;
    showImport.value = true;
    flash(notice);
  };
  usePasteShortcut(
    async (clipboard) => {
      if ('problem' in clipboard) {
        openWithNotice(i18n.t('fitting.window.clipboardEmpty'));
        return;
      }
      importFormat.value = 'auto';
      importText.value = clipboard.text;
      // 第一次导入要等引擎或各语言物品名下载，超过片刻就提示正在导入
      const notice = () => flash(i18n.t('fitting.window.importing'));
      const delay = window.setTimeout(notice, 400);
      const repeat = window.setInterval(notice, 2600);
      try {
        await importFit();
      } finally {
        window.clearTimeout(delay);
        window.clearInterval(repeat);
      }
      if (importError.value) {
        openWithNotice(i18n.t('fitting.window.pasteFailed', { error: importError.value }));
      } else {
        showExport.value = false;
      }
    },
    { claimFromInput: looksLikeFit },
  );

  const onKeydown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || isTextEditingTarget(event.target)) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'c' && !event.altKey && !event.shiftKey) {
      if (!event.repeat && !hasTextSelection()) {
        event.preventDefault();
        if (hasShip.value && !showExport.value) {
          openExport();
        }
      }
      return;
    }
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        redoFit();
      } else {
        undoFit();
      }
    } else if (key === 'y') {
      event.preventDefault();
      redoFit();
    }
  };
  return { onKeydown };
}
