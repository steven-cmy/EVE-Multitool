import { ref, computed, watch } from 'vue';
import { encodeGroups, GROUPS_PARAM } from '@/modules/fitting/domain/weaponGroups';
import { toEft } from '@/modules/fitting/domain/model';
import { buildDna, buildFittingXml } from '@/modules/fitting/domain/formats';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitInfo } from '@/modules/fitting/ui/useFitInfo';
import { scenarioOf } from '@/modules/fitting/domain/scenario';
import { encodeScenario, SCENARIO_PARAM } from '@/modules/fitting/domain/scenarioLink';
import { loadExportDetails } from '@/modules/fitting/ui/loadExportDetails';

export type FitExportDeps = Pick<
  ReturnType<typeof useFitBase>,
  'activeTab' | 'fit' | 'fitName' | 'englishName' | 'typeName' | 'flash' | 'showExport' | 'i18n'
> &
  Pick<ReturnType<typeof useFitInfo>, 'counts'>;

export function useFitExport(deps: FitExportDeps) {
  const { activeTab, fit, fitName, englishName, typeName, flash, showExport, i18n, counts } = deps;
  const exportFormat = ref<'eft' | 'dna' | 'xml' | 'esf' | 'esf-link' | 'esi'>('eft');
  const exportText = ref('');
  const exportBusy = ref(false);

  const generateExport = async () => {
    if (!activeTab.value) {
      return;
    }
    exportBusy.value = true;
    try {
      if (exportFormat.value === 'eft') {
        exportText.value = toEft(fit.value, fitName.value, englishName, {
          ...(await loadExportDetails(fit.value)),
          slots: counts.value,
        });
      } else if (exportFormat.value === 'dna') {
        exportText.value = buildDna(fit.value, await loadExportDetails(fit.value));
      } else if (exportFormat.value === 'xml') {
        exportText.value = buildFittingXml(
          fit.value,
          fitName.value || 'Fitting',
          typeName,
          await loadExportDetails(fit.value),
        );
      } else {
        exportText.value = await getEngineClient().exportFit(fit.value, exportFormat.value);
      }
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err));
      exportText.value = '';
    } finally {
      exportBusy.value = false;
    }
  };

  const openExport = () => {
    showExport.value = true;
    void generateExport();
  };

  const exportFormats = computed(() => [
    { value: 'eft', label: 'EFT' },
    { value: 'dna', label: 'DNA' },
    { value: 'xml', label: 'XML' },
    { value: 'esf', label: 'ESF' },
    { value: 'esf-link', label: i18n.t('fitting.editor.exportFormat.esfLink') },
    { value: 'esi', label: 'ESI JSON' },
  ]);

  watch(exportFormat, () => {
    if (showExport.value) {
      void generateExport();
    }
  });

  const copyExport = async () => {
    try {
      await navigator.clipboard.writeText(exportText.value);
      flash(i18n.t('fitting.editor.exported'));
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err));
    }
  };

  const downloadExport = () => {
    const extensions = {
      eft: 'eft',
      dna: 'dna',
      xml: 'xml',
      esf: 'esf',
      'esf-link': 'txt',
      esi: 'json',
    };
    const blob = new Blob([exportText.value], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fitName.value || 'fitting'}.${extensions[exportFormat.value]}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  /** 分享链接：esf/1 链接，和 eveship.fit 的 ?fit= 参数兼容；指挥加成等另放一个参数 */
  const shareLink = async () => {
    try {
      const client = getEngineClient();
      const link = await client.exportLink(fit.value);
      const scenario = await encodeScenario(scenarioOf(fit.value), (own) => client.exportLink(own));
      const url = new URL(window.location.href);
      url.searchParams.set('fit', link.startsWith('esf1:') ? link : `esf1:${link}`);
      if (scenario) {
        url.searchParams.set(SCENARIO_PARAM, scenario);
      } else {
        url.searchParams.delete(SCENARIO_PARAM);
      }
      const groups = encodeGroups(fit.value);
      if (groups) {
        url.searchParams.set(GROUPS_PARAM, groups);
      } else {
        url.searchParams.delete(GROUPS_PARAM);
      }
      await navigator.clipboard.writeText(url.toString());
      flash(i18n.t('fitting.window.shareCopied'));
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err));
    }
  };
  return {
    exportFormat,
    exportText,
    exportBusy,
    openExport,
    exportFormats,
    copyExport,
    downloadExport,
    shareLink,
  };
}
