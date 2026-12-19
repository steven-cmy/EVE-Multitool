import { nextTick, ref } from 'vue';
import {
  collectKills,
  manualFromState,
  serializeState,
} from '@/modules/battle-report/domain/shareState';
import { loadShare, saveShare, ShareError } from '@/modules/battle-report/domain/shareApi';
import { setFrozenKills } from '@/modules/battle-report/domain/frozenSource';
import { editsFromQuery } from '@/modules/battle-report/domain/battleEdits';
import type { useBrBase } from '@/modules/battle-report/ui/useBrBase';

type Base = ReturnType<typeof useBrBase>;

export type BrSnapshotDeps = Pick<
  Base,
  | 'route'
  | 'router'
  | 'i18n'
  | 'level'
  | 'selectedId'
  | 'ourSideId'
  | 'manual'
  | 'battleEdits'
  | 'result'
  | 'expansion'
  | 'opExpansion'
  | 'shareCode'
  | 'sharedAt'
  | 'error'
  | 'operationPool'
> & {
  /** 当前这场的分享图（PNG）；画不出来就返回 undefined，保存照样进行 */
  makeShareImage?: () => Promise<Blob | undefined>;
  withListMode: (query: Record<string, string>) => Record<string, string>;
  /** 按查询参数发起一次查询（地址栏里的那一套），返回是否真的查了 */
  startFromQuery: (query: Record<string, unknown>) => Promise<boolean>;
  stopZkbRefresh: () => void;
};

/** 保存并分享战报，以及打开别人分享的快照 */
export function useBrSnapshot(deps: BrSnapshotDeps) {
  const {
    route,
    router,
    i18n,
    level,
    selectedId,
    ourSideId,
    manual,
    battleEdits,
    result,
    expansion,
    opExpansion,
    shareCode,
    sharedAt,
    error,
    operationPool,
    withListMode,
    startFromQuery,
    stopZkbRefresh,
  } = deps;

  const saving = ref(false);
  const saveStatus = ref('');
  const saveError = ref('');

  const errorText = (failure: unknown): string => {
    const code = failure instanceof ShareError ? failure.code : 'failed';
    switch (code) {
      case 'offline':
      case 'network':
        return i18n.t(`br.save.${code}`);
      case 'rate_limited':
        return i18n.t('br.save.rateLimited');
      case 'too_many_kills':
        return i18n.t('br.save.tooMany', { max: 20000 });
      case 'state_too_large':
        return i18n.t('br.save.stateTooLarge');
      case 'too_many_new_kills':
        return i18n.t('br.save.tooManyNew');
      case 'kills_missing':
        return i18n.t('br.save.killsMissing');
      default:
        return i18n.t('br.save.failed');
    }
  };

  const save = async () => {
    if (saving.value || !result.value) return;
    saving.value = true;
    saveStatus.value = '';
    saveError.value = '';
    try {
      const state = serializeState({
        query: route.query,
        level: level.value,
        selectedId: selectedId.value,
        edits: battleEdits.value,
        manual: manual.value,
        ourSideId: ourSideId.value,
      });
      const kills = collectKills(
        result.value.kills,
        expansion.value?.kills,
        opExpansion.value?.kills,
        // 只带上已经加入战报的那些
        battleEdits.value.adds.flatMap((id) => operationPool.value.get(id)?.kills ?? []),
      );
      // 链接预览用的图：画失败了不影响保存
      const image = await Promise.resolve(deps.makeShareImage?.()).catch(() => undefined);
      const code = await saveShare({ state, kills, image });
      shareCode.value = code;
      sharedAt.value = 0;
      await router.replace({ query: withListMode({}) }).catch(() => undefined);
      const url = `${location.origin}${router.resolve({ query: { share: code } }).href}`;
      try {
        await navigator.clipboard.writeText(url);
        saveStatus.value = i18n.t('br.save.copied');
      } catch {
        saveStatus.value = i18n.t('br.save.copyFailed', { url });
      }
    } catch (failure) {
      saveError.value = errorText(failure);
    } finally {
      saving.value = false;
    }
  };

  /** 打开分享链接：用快照里冻结的击杀、按保存时的查询重算，再套上保存时的编辑 */
  const openShare = async (code: string) => {
    error.value = '';
    let loaded;
    try {
      loaded = await loadShare(code);
    } catch (failure) {
      error.value = errorText(failure);
      return;
    }
    if (!loaded) {
      error.value = i18n.t('br.save.notFound');
      return;
    }
    stopZkbRefresh();
    const fromUrl = editsFromQuery(route.query.bm, route.query.bs, route.query.ba);
    setFrozenKills(loaded.kills);
    shareCode.value = loaded.code;
    sharedAt.value = loaded.createdAt;
    const { state } = loaded;
    const ran = await startFromQuery(state.query);
    if (!ran) return;
    battleEdits.value = state.edits;
    if (fromUrl.merges.length || fromUrl.splits.length || fromUrl.adds.length) {
      battleEdits.value = fromUrl;
    }
    manual.value = manualFromState(state);
    ourSideId.value = state.ourSideId;
    if (level.value !== state.level) {
      level.value = state.level;
      await nextTick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (state.selectedId !== undefined) selectedId.value = state.selectedId;
    await router.replace({ query: withListMode(state.query) }).catch(() => undefined);
  };

  /** 去掉快照，用保存时的查询重新查最新数据 */
  const requery = async () => {
    const code = shareCode.value;
    if (!code) return;
    let loaded;
    try {
      loaded = await loadShare(code);
    } catch (failure) {
      error.value = errorText(failure);
      return;
    }
    setFrozenKills(undefined);
    shareCode.value = '';
    sharedAt.value = 0;
    if (!loaded) return;
    await startFromQuery(loaded.state.query);
    await router.replace({ query: withListMode(loaded.state.query) }).catch(() => undefined);
  };

  return { saving, saveStatus, saveError, save, openShare, requery };
}
