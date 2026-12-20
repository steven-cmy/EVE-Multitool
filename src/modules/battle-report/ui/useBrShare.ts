import { getImageUrl, getBadgeUrls } from '@/core/images';
import { ref } from 'vue';
import {
  buildShareModel,
  canvasToBlob,
  renderShareCanvas,
  renderOgCanvas,
  copyImageBlob,
  downloadBlob,
} from '@/modules/battle-report/domain/share';
import { formatCompactPrice } from '@/shared/price/format';
import { mainPod } from '@/modules/battle-report/domain/pilots';
import { useBrUnits } from '@/modules/battle-report/ui/useBrUnits';
import { useBrSystemSearch } from '@/modules/battle-report/ui/useBrSystemSearch';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';
import { useBrSides } from '@/modules/battle-report/ui/useBrSides';
import { useBrDetail } from '@/modules/battle-report/ui/useBrDetail';
import { useBrNames } from '@/modules/battle-report/ui/useBrNames';

export type BrShareDeps = Pick<ReturnType<typeof useBrUnits>, 'current'> &
  Pick<ReturnType<typeof useBrSystemSearch>, 'systemList'> &
  Pick<ReturnType<typeof useBrBase>, 'i18n' | 'formatUtc'> &
  Pick<ReturnType<typeof useBrSides>, 'rows'> &
  Pick<
    ReturnType<typeof useBrDetail>,
    | 'totalPilots'
    | 'pilotData'
    | 'partyCategory'
    | 'partyId'
    | 'groupParts'
    | 'listMode'
    | 'characterName'
    | 'orgText'
    | 'formatDamage'
  > &
  Pick<ReturnType<typeof useBrNames>, 'shipName' | 'techOf'>;

export function useBrShare(deps: BrShareDeps) {
  const {
    current,
    systemList,
    i18n,
    formatUtc,
    rows,
    totalPilots,
    pilotData,
    partyCategory,
    partyId,
    groupParts,
    listMode,
    characterName,
    orgText,
    formatDamage,
    shipName,
    techOf,
  } = deps;
  /** 分享图用的图标地址（和页面上的小图标同一个图片服务） */
  const iconUrl = (
    category: 'alliances' | 'characters' | 'corporations' | 'types',
    id: number,
  ): string | undefined => {
    try {
      return getImageUrl({ category, id, size: 64 });
    } catch {
      return undefined;
    }
  };

  const sharing = ref(false);
  const shareStatus = ref('');
  /** 把当前这场画成 PNG；没有选中的战斗返回 undefined。full 是复制用的完整高清图，og 是保存分享时给链接预览的固定 1200×630 图（多的方和行省略） */
  const makeShareBlob = async (kind: 'full' | 'og' = 'full'): Promise<Blob | undefined> => {
    const entry = current.value;
    if (!entry) return undefined;
    {
      const { unit, analysis } = entry;
      const spanMs = Date.parse(unit.endedAt) - Date.parse(unit.startedAt);
      const durationSeconds = Math.max(60, spanMs / 1000);
      const hours = Math.floor(durationSeconds / 3600);
      const minutes = Math.round((durationSeconds % 3600) / 60);
      const model = buildShareModel({
        title: systemList(unit.systems),
        subtitle: `${i18n.t(`br.level.${unit.level}`)} · ${i18n.t('br.share.range', {
          start: formatUtc(Date.parse(unit.startedAt)),
          end: formatUtc(Date.parse(unit.endedAt)),
        })}`,
        metrics: [
          { label: i18n.t('br.share.iskLost'), value: formatCompactPrice(analysis.iskTotal) },
          {
            label: i18n.t('br.team.shipsLost'),
            value: String(rows.value.reduce((sum, row) => sum + row.stats.shipsLost, 0)),
          },
          { label: i18n.t('br.cols.pilots'), value: String(totalPilots.value) },
          {
            label: i18n.t('br.share.duration'),
            value: hours ? `${hours}h ${minutes}m` : `${Math.max(1, minutes)}m`,
          },
        ],
        labels: {
          pilots: i18n.t('br.cols.pilots'),
          shipsLost: i18n.t('br.team.shipsLost'),
          iskKilled: i18n.t('br.cols.iskKilled'),
          kills: i18n.t('br.cols.kills'),
          iskLost: i18n.t('br.cols.iskLost'),
          efficiency: i18n.t('br.cols.efficiency'),
          damage: i18n.t('br.team.damage'),
          lostValue: i18n.t('br.pilots.lostValue'),
          morePeople: (count) => i18n.t('br.share.morePeople', { count }),
          morePilots: (count) => i18n.t('br.share.morePilots', { count }),
          moreSides: (count) => i18n.t('br.share.moreSides', { count }),
        },
        rows: rows.value.map((row) => {
          const data = pilotData.value.get(row.id);
          return {
            id: row.id,
            label: row.label,
            stats: row.stats,
            damage: data?.damage ?? 0,
            groups: (data?.groups ?? []).map((group) => ({
              icon: iconUrl(partyCategory(group.party), partyId(group.party)),
              name: groupParts(row.id, group.party).main,
              sub: groupParts(row.id, group.party).sub,
              pilots: group.pilots,
            })),
            pilots:
              listMode.value === 'ship'
                ? (data?.ships ?? []).map((ship) => ({
                    name: shipName(ship.shipTypeID),
                    badgeUrl: techOf(ship.shipTypeID)
                      ? getBadgeUrls(`meta-${techOf(ship.shipTypeID)}`)[0]
                      : undefined,
                    badgeText: techOf(ship.shipTypeID)
                      ? i18n.t(`br.tech.${techOf(ship.shipTypeID)}`)
                      : undefined,
                    shipName: '',
                    shipIcon: iconUrl('types', ship.shipTypeID),
                    org: i18n.t('br.share.shipPilots', { count: ship.pilots }),
                    lostValue: ship.lostValue,
                    losses: ship.losses,
                    damage: ship.damage,
                  }))
                : (data?.pilots ?? []).map((pilot) => ({
                    name: characterName(pilot.characterID),
                    shipName:
                      shipName(pilot.ships[0] ?? 0) +
                      (pilot.ships.length > 1 ? ` +${pilot.ships.length - 1}` : ''),
                    shipIcon: iconUrl('types', pilot.ships[0] ?? 0),
                    podIcon: mainPod(pilot) && iconUrl('types', mainPod(pilot)!.shipTypeID),
                    corpIcon: pilot.corporationID
                      ? iconUrl('corporations', pilot.corporationID)
                      : undefined,
                    allianceIcon: pilot.allianceID
                      ? iconUrl('alliances', pilot.allianceID)
                      : undefined,
                    org: orgText(pilot),
                    lostValue: pilot.lostValue,
                    losses: pilot.losses,
                    damage: pilot.damage,
                  })),
          };
        }),
        footer: i18n.t('br.share.footer'),
        formatIsk: formatCompactPrice,
        formatDamage,
      });
      return canvasToBlob(
        kind === 'og' ? await renderOgCanvas(model) : await renderShareCanvas(model, 2),
      );
    }
  };

  const copyShare = async () => {
    const entry = current.value;
    if (!entry) return;
    sharing.value = true;
    shareStatus.value = '';
    try {
      const { unit } = entry;
      const blob = await makeShareBlob();
      if (!blob) return;
      if (await copyImageBlob(blob)) {
        shareStatus.value = i18n.t('br.share.copied');
      } else {
        downloadBlob(blob, `battle-report-${unit.id}.png`);
        shareStatus.value = i18n.t('br.share.downloaded');
      }
    } catch {
      shareStatus.value = i18n.t('br.share.failed');
    } finally {
      sharing.value = false;
    }
  };
  return { sharing, shareStatus, copyShare, makeShareBlob };
}
