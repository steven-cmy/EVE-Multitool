import { isTextEditingTarget } from '@/modules/fitting/domain/keyboard';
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
  /** Ctrl+V：读剪贴板，用自动识别直接导入；失败时打开导入窗口，带着内容和错误 */
  const pasteImport = async () => {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      flash(i18n.t('fitting.window.clipboardDenied'));
      return;
    }
    if (text.trim() === '') {
      flash(i18n.t('fitting.window.clipboardEmpty'));
      return;
    }
    importFormat.value = 'auto';
    importText.value = text;
    await importFit();
    if (importError.value) {
      showImport.value = true;
    }
  };

  const onKeydown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || isTextEditingTarget(event.target)) {
      return;
    }
    const key = event.key.toLowerCase();
    if ((key === 'c' || key === 'v') && !event.altKey && !event.shiftKey) {
      if (!event.repeat && !hasTextSelection()) {
        event.preventDefault();
        if (key === 'c') {
          if (hasShip.value && !showExport.value) {
            openExport();
          }
        } else if (!showImport.value) {
          void pasteImport();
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
