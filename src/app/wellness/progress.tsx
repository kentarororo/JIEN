import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { AppText, Button, Card, ProgressBar, Screen, SectionHeading, StatePanel } from '@/components/ui';
import { ScreenSkeleton } from '@/components/motion';
import { useScreenData } from '@/hooks/use-screen-data';
import { getAdaptiveNutritionHistory, getLatestWellnessCheckIn, getNutritionTarget, listVolumeHistory } from '@/lib/db';
import { useSQLiteContext } from '@/lib/db/database-context';
import { formatShortDate, shiftLocalDateKey, toLocalDateKey } from '@/lib/time';
import { weeklyReview } from '@/lib/weekly-review';
import { spacing, typography, useJienTheme } from '@/theme';

const metrics = [
  ['work','Training · kg × reps'],
  ['protein','Protein · g/day'],
  ['calories','Calories · kcal/day'],
  ['weight','Weight trend · kg'],
] as const;

export default function ProgressScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { colors } = useJienTheme();
  const wide = useWindowDimensions().width > 820;
  const {data,loading,error,reload} = useScreenData(useCallback(async () => {
    const today = toLocalDateKey();
    const [days, sets, target, check] = await Promise.all([
      getAdaptiveNutritionHistory(db, 56), listVolumeHistory(db), getNutritionTarget(db), getLatestWellnessCheckIn(db),
    ]);
    const review = weeklyReview(today,days,sets,target);
    const recent = check && toLocalDateKey(new Date(check.loggedAt)) >= shiftLocalDateKey(today,-6) ? check : null;
    return { ...review, recent, target, today };
  },[db]));
  if (error) return <Screen><StatePanel title="Progress unavailable" body={error} actionLabel="Try again" onAction={() => void reload()} /></Screen>;
  if (loading && !data) return <Screen><ScreenSkeleton layout="wellness" label="Reading local logs" /></Screen>;
  if (!data) return <Screen><StatePanel title="No records yet" body="Log a meal to start your review." actionLabel="Add food" onAction={() => router.push('/meals/new')} /></Screen>;

  const {weeks,headline,why,action,complete,weights,target,recent} = data;
  const muted = {color:colors.textMuted};
  const empty = weeks.every(week => !week.days && !week.partial && week.work == null && week.weight == null);
  return <Screen>
    <View style={[styles.columns, wide && styles.wide]}>
      <View style={styles.column}>
        <AppText style={[styles.label,muted]}>Last 7 days · through {formatShortDate(data.today+'T12:00:00')}</AppText>
        <AppText accessibilityRole="header" style={styles.title}>{empty ? 'Start your first review' : headline}</AppText>
        <AppText>{complete} complete food {complete === 1 ? 'day' : 'days'} · {weights} {weights === 1 ? 'weigh-in' : 'weigh-ins'}</AppText>
        <View style={{gap:spacing.xs}}>
          <AppText style={styles.label}>{data.work == null ? 'No working sets logged' : `${data.work.toLocaleString()} kg × reps`}{data.previousWork == null ? '' : ` · ${data.previousWork.toLocaleString()} in the prior 7 days`}</AppText>
          <AppText style={muted}>Daily average · {data.calories?.toLocaleString() ?? '—'}{target ? ` / ${target.caloriesKcal.toLocaleString()}` : ''} kcal · {data.protein ?? '—'}{target ? ` / ${target.proteinG}` : ''} g protein</AppText>
        </View>
        <AppText style={muted}>{why}</AppText>
        {recent && (recent.energyScore || recent.moodScore || recent.sorenessScore) ? (
          <AppText>Check-in · {formatShortDate(recent.loggedAt)} · {[
            recent.energyScore && `Energy ${recent.energyScore}/5`,
            recent.moodScore && `Mood ${recent.moodScore}/5`,
            recent.sorenessScore && `Soreness ${recent.sorenessScore}/5`,
          ].filter(Boolean).join(' · ')}</AppText>
        ) : null}
        <Card style={{backgroundColor:colors.surfaceRaised}}>
          <AppText style={[styles.label,{color:colors.accent}]}>This week</AppText>
          <AppText style={styles.change}>{action.title}</AppText>
          <AppText>{action.reason}</AppText>
          <Button label={action.link === '/food' ? 'Open food log' : action.link === '/meals/new' ? 'Add food' : action.link === '/train' ? 'Open training' : action.link === '/settings/macros' ? 'Review targets' : 'Weigh in'} onPress={() => router.push(action.link as never)} />
        </Card>
      </View>
      <View style={[styles.column, wide && {flexGrow:1.4}]}>
        <SectionHeading title="Four weeks" detail="Week starting Monday · current week in progress" />
        <Card>
          <View style={styles.row}>
            {weeks.map((week,i) => <AppText key={week.start} style={[styles.cell,styles.label,{color:i === 3 ? colors.accent : colors.textMuted}]}>{formatShortDate(week.start+'T12:00:00')}</AppText>)}
          </View>
          {metrics.map(([key,label]) => {
            const high = Math.max(1,...weeks.map(week => week[key] ?? 0));
            return <View key={key} style={[styles.group,{borderColor:colors.border}]}>
              <AppText style={styles.label}>{label}</AppText>
              <View style={styles.row}>
                {weeks.map((week,index) => {
                  const value = week[key];
                  return <View style={styles.cell} key={week.start}>
                    <AppText accessibilityLabel={`${week.start}, ${label}, ${value ?? 'no data'}`} style={[styles.number,{color:index === 3 ? colors.accent : colors.text}]}>
                      {value == null ? '—' : key === 'weight' ? value.toFixed(1) : Math.round(value).toLocaleString()}
                    </AppText>
                    {key !== 'weight' ? <ProgressBar value={(value ?? 0)/high} color={index === 3 ? colors.accent : colors.wood} /> : null}
                  </View>;
                })}
              </View>
            </View>;
          })}
          <AppText style={styles.label}>Complete food days</AppText>
          <View style={styles.row}>{weeks.map(week => <AppText key={week.start} style={styles.cell}>{week.days}</AppText>)}</View>
        </Card>
        <AppText style={[styles.note,muted]}>Food averages exclude partial and unusually low days. Weight uses the last smoothed value each week. A dash means no usable entry.</AppText>
        {!data.trend.trendWeightReady ? <AppText style={[styles.note,muted]}>Early weight estimate · {data.trend.trendWeightDays} of {data.trend.trendWeightRequiredDays} weigh-in days</AppText> : null}
      </View>
    </View>
  </Screen>;
}

const styles = StyleSheet.create({
  columns:{gap:spacing.xl},
  wide:{flexDirection:'row',gap:spacing.xxl},
  column:{flexGrow:1,flexBasis:'auto',flexShrink:1,minWidth:0,gap:spacing.md},
  row:{flexDirection:'row',gap:spacing.xs},
  cell:{flex:1,minWidth:0,gap:spacing.xs},
  group:{borderTopWidth:StyleSheet.hairlineWidth,paddingTop:spacing.sm,gap:spacing.xs},
  label:{...typography.label,fontWeight:'600'},
  number:{...typography.label,fontWeight:'700',fontVariant:['tabular-nums']},
  note:{...typography.label},
  title:{...typography.title,fontWeight:'700'},
  change:{...typography.section,fontWeight:'600'},
});
