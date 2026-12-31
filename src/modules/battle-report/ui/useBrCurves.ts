import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { buildCurves } from '@/modules/battle-report/domain/curves';
import { buildKillList } from '@/modules/battle-report/domain/killList';
import { type TimelineKill } from '@/modules/battle-report/domain/timeline';
import { OTHER_COLOR } from '@/modules/battle-report/domain/colors';
import { formatCompactPrice } from '@/shared/price/format';
import { useBrUnits } from '@/modules/battle-report/ui/useBrUnits';
import { useBrSides } from '@/modules/battle-report/ui/useBrSides';
import { useBrDetail } from '@/modules/battle-report/ui/useBrDetail';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';
import { useBrNames } from '@/modules/battle-report/ui/useBrNames';
import { keepOnBack } from '@/shared/back/pageMemory';

export type BrCurvesDeps = Pick<ReturnType<typeof useBrUnits>, 'current'> &
  Pick<ReturnType<typeof useBrSides>, 'rows'> &
  Pick<ReturnType<typeof useBrDetail>, 'colorOfSide'> &
  Pick<ReturnType<typeof useBrBase>, 'formatUtc'> &
  Pick<ReturnType<typeof useBrNames>, 'shipName'>;

export function useBrCurves(deps: BrCurvesDeps) {
  const { t } = useI18n();
  const { current, rows, colorOfSide, formatUtc, shipName } = deps;
  /** 各方累计曲线（总伤害、损失 ISK） */
  const curves = computed(() =>
    current.value
      ? buildCurves(
          current.value.unit.kills,
          current.value.analysis.assignment,
          rows.value.map((row) => row.id),
        )
      : { startMs: 0, endMs: 0, bySide: new Map() },
  );
  const scoreCurve = ref<'isk' | 'points'>('isk');
  const timelineMetric = ref<'isk' | 'points'>('isk');
  keepOnBack('br.scoreCurve', scoreCurve);
  keepOnBack('br.timelineMetric', timelineMetric);
  const formatPoints = (value: number): string => String(Math.round(value));
  const curveSeries = (kind: 'damage' | 'isk' | 'points') =>
    new Map([...curves.value.bySide].map(([id, c]) => [id, c[kind]]));

  const sideLabels = computed(() =>
    Object.fromEntries(rows.value.map((row) => [row.id, row.label])),
  );
  const killList = computed(() =>
    current.value ? buildKillList(current.value.unit.kills, current.value.analysis.assignment) : [],
  );

  const timelineKills = computed<TimelineKill[]>(() =>
    killList.value.map((row) => ({
      id: row.killmailID,
      time: row.time,
      shipTypeID: row.shipTypeID,
      url: row.url,
      color: row.sideId ? colorOfSide(row.sideId) : OTHER_COLOR,
      title: [
        formatUtc(Date.parse(row.time)),
        shipName(row.shipTypeID),
        formatCompactPrice(row.isk),
        ...(row.internal ? [`${t('br.detail.internal')}: ${t('br.timeline.internalHint')}`] : []),
      ].join(' · '),
      internal: row.internal,
    })),
  );
  return {
    curves,
    scoreCurve,
    timelineMetric,
    formatPoints,
    curveSeries,
    sideLabels,
    killList,
    timelineKills,
  };
}
