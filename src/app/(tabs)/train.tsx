import { Link, useRouter } from 'expo-router';
import { useSQLiteContext } from '@/lib/db/database-context';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText, Button, Card, Field, Pill, ProgressBar, Screen, ScreenHeading, SectionHeading, StatePanel } from '@/components/ui';
import { useScreenData } from '@/hooks/use-screen-data';
import { TrainingProgrammeCard } from '@/components/training-programme-card';
import { getTrainingAdherence, getTrainingProgrammeProgress } from '@/lib/db';
import { getWorkoutProgressComparison, listPlannedWorkoutsForDate, listRecentWorkouts, listUpcomingPlannedWorkouts, listVolumeHistory } from '@/lib/db';
import { aggregateWeeklyVolume, buildMuscleGroupAdvisory, buildMuscleGroupTrends, buildMuscleVolumeDropFlags, muscleGroupLabel, type MuscleGroupAdvisory, type MuscleGroupTrend, type WeeklyVolume } from '@/lib/progression';
import { formatShortDate, formatTime, toLocalDateKey } from '@/lib/time';
import { filterWorkoutHistory, groupWorkoutHistoryByMonth } from '@/lib/training/history';
import { buildMuscleWeeklyTrend, progressChartMuscles, PROGRESS_CHART_RANGES, type MuscleWeeklyTrendPoint, type ProgressChartRange } from '@/lib/training/progress-charts';
import { radii, spacing, typography, useJienTheme } from '@/theme';

export default function TrainScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { colors } = useJienTheme();
  const [trainingView, setTrainingView] = useState<'overview' | 'history'>('overview');
  const [showAllMuscles, setShowAllMuscles] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyMuscle, setHistoryMuscle] = useState<string | null>(null);
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(12);
  const [showAllHistoryMuscles, setShowAllHistoryMuscles] = useState(false);
  const [muscleChartRange, setMuscleChartRange] = useState<ProgressChartRange>(12);
  const [muscleChartGroup, setMuscleChartGroup] = useState<string | null>(null);
  const loader = useCallback(async () => {
    const [workouts, planned, volumeSets, progress, programme, adherence, todayPlans] = await Promise.all([
      listRecentWorkouts(db, 100),
      listUpcomingPlannedWorkouts(db),
      listVolumeHistory(db, new Date(Date.now() - 370 * 86_400_000)),
      getWorkoutProgressComparison(db),
      getTrainingProgrammeProgress(db),
      getTrainingAdherence(db),
      // Today's plan even after its time has passed, so the gym session is one tap (issue 125).
      listPlannedWorkoutsForDate(db, toLocalDateKey()),
    ]);
    const weeks = aggregateWeeklyVolume(volumeSets);
    return {
      workouts,
      planned,
      todayPlan: todayPlans[0] ?? null,
      volumeSets,
      weeks,
      advisory: buildMuscleGroupAdvisory(volumeSets),
      muscleTrends: buildMuscleGroupTrends(weeks),
      volumeDropFlags: buildMuscleVolumeDropFlags(weeks),
      progress,
      programme,
      adherence,
    };
  }, [db]);
  const { data, error, loading, reload } = useScreenData(loader);
  const filteredHistory = useMemo(
    () => filterWorkoutHistory(data?.workouts ?? [], historyQuery, historyMuscle),
    [data?.workouts, historyMuscle, historyQuery],
  );
  const filterActive = Boolean(historyQuery.trim() || historyMuscle);
  const visibleHistory = filterActive ? filteredHistory : filteredHistory.slice(0, visibleHistoryCount);
  const historyGroups = useMemo(() => groupWorkoutHistoryByMonth(visibleHistory), [visibleHistory]);
  const historyMuscles = useMemo(() => [...new Set((data?.workouts ?? []).flatMap((workout) => workout.muscleGroups))]
    .sort((a, b) => muscleGroupLabel(a).localeCompare(muscleGroupLabel(b))), [data?.workouts]);
  const visibleHistoryMuscles = useMemo(() => {
    if (showAllHistoryMuscles) return historyMuscles;
    const primary = historyMuscles.slice(0, 7);
    return historyMuscle && !primary.includes(historyMuscle) ? [...primary, historyMuscle] : primary;
  }, [historyMuscle, historyMuscles, showAllHistoryMuscles]);
  const chartMuscles = useMemo(() => progressChartMuscles(
    data?.weeks ?? [],
    data?.programme?.programme.targets.map((target) => target.muscleGroup) ?? [],
  ).sort((a, b) => muscleGroupLabel(a).localeCompare(muscleGroupLabel(b))), [data?.programme, data?.weeks]);
  const activeChartMuscle = muscleChartGroup && chartMuscles.includes(muscleChartGroup)
    ? muscleChartGroup
    : chartMuscles[0] ?? null;
  const muscleChartPoints = useMemo(() => activeChartMuscle
    ? buildMuscleWeeklyTrend(data?.weeks ?? [], activeChartMuscle, muscleChartRange)
    : [], [activeChartMuscle, data?.weeks, muscleChartRange]);
  const muscleChartTarget = data?.programme?.programme.targets
    .find((target) => target.muscleGroup === activeChartMuscle)?.weeklySetCredits ?? null;
  const muscleChartSessionCount = useMemo(() => activeChartMuscle ? new Set(
    (data?.volumeSets ?? [])
      .filter((set) => set.kind !== 'warmup' && (set.primaryMuscleGroup === activeChartMuscle || set.secondaryMuscleGroups.includes(activeChartMuscle)))
      .map((set) => set.completedAt),
  ).size : 0, [activeChartMuscle, data?.volumeSets]);

  return (
    <Screen>
      <ScreenHeading title="Training" />
      <View accessibilityRole="tablist" style={[styles.viewSwitcher, { backgroundColor: colors.surfaceMuted }]}>
        <Pill label="Overview" active={trainingView === 'overview'} onPress={() => setTrainingView('overview')} />
        <Pill label={data?.workouts.length ? `History ${data.workouts.length}` : 'History'} active={trainingView === 'history'} onPress={() => setTrainingView('history')} />
      </View>
      {loading && !data ? <StatePanel title="Loading workouts" body="Reading your on-device history." loading /> : null}
      {error ? <StatePanel title="Workouts are unavailable" body={error} actionLabel="Try again" onAction={() => void reload()} /> : null}
      {!loading && !error && data?.workouts.length === 0 && data.planned.length === 0 ? <StatePanel title="No workouts yet" body="Plan the work ahead or start with one exercise and record the sets you completed." actionLabel="Plan your first workout" onAction={() => router.push('/workouts/plan' as never)} /> : null}
      {trainingView === 'overview' ? <>
      {data ? <Card accessibilityLabel="Next workout summary">
        <AppText style={styles.title}>Next workout</AppText>
        <AppText style={styles.title}>{data.todayPlan?.title ?? data.planned[0]?.title ?? 'Unplanned session'}</AppText>
        <AppText style={{ color: colors.textMuted }}>{data.todayPlan || data.planned[0] ? 'Saved plan available to start.' : 'Log a session or choose a plan below.'}</AppText>
      </Card> : null}
      {data?.workouts.length ? <View accessibilityLabel="Recent workouts" style={styles.list}>
        <SectionHeading title="Recent workouts" />
        {data.workouts.slice(0, 3).map((workout) => <Link key={workout.id} href={{ pathname: '/workouts/[id]', params: { id: workout.id } }} asChild>
          <Pressable accessibilityLabel={`Open ${workout.title} from ${formatShortDate(workout.completedAt ?? workout.performedOn)}`} style={({ pressed }) => [styles.recentRow, { borderBottomColor: colors.border }, pressed && styles.pressed]}>
            <View style={styles.flex}><AppText style={styles.title}>{workout.title}</AppText><AppText style={{ color: colors.textMuted }}>{formatShortDate(workout.completedAt ?? workout.performedOn)} · {workout.setCount} sets</AppText></View>
            <AppText style={{ color: colors.textMuted }}>{formatWork(workout.totalVolumeKg)}</AppText>
          </Pressable>
        </Link>)}
      </View> : null}
      <View accessibilityLabel="Log training" style={styles.list}>
        {data?.todayPlan ? <Button icon="play-outline" label={`Start today's workout · ${data.todayPlan.title}`} onPress={() => router.push({ pathname: '/workouts/new', params: { planWorkoutId: data.todayPlan!.id } })} variant="secondary" /> : null}
        <Button icon="barbell-outline" label="Log workout" accessibilityLabel="Log workout" onPress={() => router.push('/workouts/new')} />
        <View style={styles.trainingTools}>
          <Button label="Plan workout" onPress={() => router.push('/workouts/plan' as never)} variant="quiet" />
          <Button label="Exercise targets" onPress={() => router.push('/exercises' as never)} variant="quiet" />
          <Button label="Log cardio" onPress={() => router.push('/cardio' as never)} variant="quiet" />
        </View>
      </View>

      {data ? <TrainingProgrammeCard progress={data.programme} adherence={data.adherence} onEdit={() => router.push('/workouts/programme' as never)} onPlan={() => router.push({ pathname: '/workouts/plan', params: { source: 'programme_targets' } } as never)} /> : null}
      {data && !data.programme ? <MuscleAdvisoryCard advisory={data.advisory} onPlan={() => router.push({ pathname: '/workouts/plan', params: { source: 'advisory' } } as never)} onLog={() => router.push('/workouts/new')} /> : null}
      {data?.planned.length ? <>
        <SectionHeading title="Workout plans" detail={`${data.planned.length} saved session${data.planned.length === 1 ? '' : 's'}`} />
        <View style={styles.list}>{data.planned.map((workout) => (
          <View key={workout.id}>
          <Link href={{ pathname: '/workouts/new', params: { planWorkoutId: workout.id } }} asChild>
            <Pressable><Card style={{ backgroundColor: colors.accentSoft, borderColor: colors.accent }}>
              <View style={styles.row}><AppText style={styles.title}>{workout.title}</AppText><AppText style={{ color: colors.accent, fontWeight: '700' }}>{workout.scheduledAt ? `${formatShortDate(workout.scheduledAt)} · ${formatTime(workout.scheduledAt)}` : 'No set time'}</AppText></View>
              <View style={styles.upcomingFooter}><AppText style={{ color: colors.textMuted }}>{workout.exerciseCount} exercise{workout.exerciseCount === 1 ? '' : 's'} · {workout.setCount} target sets</AppText><AppText style={{ color: colors.accent, fontWeight: '700' }}>Start / resume ›</AppText></View>
            </Card></Pressable>
          </Link>
          <Button label={`Review ${workout.title} plan`} variant="quiet" onPress={() => router.push({ pathname: '/workouts/[id]', params: { id: workout.id } })} />
          </View>
        ))}</View>
      </> : null}
      {data?.progress ? (
        <Card style={[styles.progressCard, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
          <AppText style={[styles.kicker, { color: colors.accent }]}>RECENT EXERCISE CHECK</AppText>
          {data.progress.overallChangePercent == null ? (
            <>
              <AppText style={styles.progressValue}>Baseline saved</AppText>
              <AppText style={{ color: colors.textMuted }}>A recent baseline appears after you repeat one of these exercises.</AppText>
            </>
          ) : (
            <>
              <AppText style={[styles.progressValue, { color: data.progress.overallChangePercent === 0 ? colors.textMuted : data.progress.overallChangePercent > 0 ? colors.success : colors.warning }]}>
                {formatPercent(data.progress.overallChangePercent)}
              </AppText>
              <AppText style={{ color: colors.textMuted }}>Load × reps versus each exercise’s median across up to three prior matching sessions · {data.progress.improvedExerciseCount} of {data.progress.comparableExerciseCount} repeated exercises up</AppText>
              <View style={styles.comparisonGrid}>
                <View style={[styles.comparisonMetric, { backgroundColor: colors.surfaceRaised }]}>
                  <AppText style={[styles.comparisonLabel, { color: colors.textMuted }]}>Recent baseline work</AppText>
                  <AppText style={styles.comparisonValue}>{formatWork(data.progress.baselineComparableVolumeKg)}</AppText>
                </View>
                <View style={[styles.comparisonMetric, { backgroundColor: colors.surfaceRaised }]}>
                  <AppText style={[styles.comparisonLabel, { color: colors.textMuted }]}>This session</AppText>
                  <AppText style={styles.comparisonValue}>{formatWork(data.progress.currentComparableVolumeKg)}</AppText>
                </View>
              </View>
            </>
          )}
          <View style={styles.exerciseProgressList}>
            {data.progress.exercises.slice(0, 6).map((exercise) => (
              <Link key={exercise.exerciseId} href={{ pathname: '/exercises/[id]', params: { id: exercise.exerciseId } } as never} asChild>
                <Pressable accessibilityLabel={`Open ${exercise.exerciseName} history`} style={({ pressed }) => [styles.exerciseHistoryRow, { borderTopColor: colors.border }, pressed && styles.pressed]}>
                  <View style={styles.flex}>
                    <AppText>{exercise.exerciseName}</AppText>
                    <AppText style={[styles.exerciseWork, { color: colors.textMuted }]}>
                      {exercise.baselineVolumeKg == null
                        ? `${formatWork(exercise.currentVolumeKg)} baseline`
                        : `${formatWork(exercise.baselineVolumeKg)} median (${exercise.baselineSessionCount}) → ${formatWork(exercise.currentVolumeKg)}`}
                    </AppText>
                  </View>
                  <View style={styles.exerciseHistoryEnd}>
                    <AppText style={{ color: exercise.changePercent == null ? colors.textMuted : exercise.changePercent === 0 ? colors.textMuted : exercise.changePercent > 0 ? colors.success : colors.warning, fontWeight: '700' }}>
                      {exercise.changePercent == null ? 'baseline' : formatPercent(exercise.changePercent)}
                    </AppText>
                    <AppText style={{ color: colors.accent, fontWeight: '700' }}>History ›</AppText>
                  </View>
                </Pressable>
              </Link>
            ))}
          </View>
          <Button label="Use as next-session template" onPress={() => router.push({ pathname: '/workouts/new', params: { templateWorkoutId: data.progress!.workoutId } })} variant="secondary" />
        </Card>
      ) : null}
      {data?.weeks.at(-1) ? (
        <Card>
          <View style={styles.row}><View><AppText style={styles.title}>Load and rep detail</AppText><AppText style={{ color: colors.textMuted }}>{formatWork(data.weeks.at(-1)!.totalKg)} this logged week</AppText></View></View>
          <WeeklyWorkTrend weeks={data.weeks} />
          <AppText style={[styles.chartNote, { color: colors.textMuted }]}>Completed working, failure and drop-set load × reps—not a strength or muscle-growth score.</AppText>
        </Card>
      ) : null}
      {data && muscleChartSessionCount >= 2 && activeChartMuscle ? <>
        <SectionHeading title="Muscle trends" detail="Weekly training-set credits and logged work" />
        <Card>
          <ChartRangePicker value={muscleChartRange} onChange={setMuscleChartRange} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.muscleChartFilters}>
            {chartMuscles.map((muscle) => <Pill key={muscle} label={muscleGroupLabel(muscle)} active={activeChartMuscle === muscle} onPress={() => setMuscleChartGroup(muscle)} />)}
          </ScrollView>
          <MuscleWeeklyCharts muscleGroup={activeChartMuscle} points={muscleChartPoints} targetSetCredits={muscleChartTarget} />
          <AppText style={[styles.chartNote, { color: colors.textMuted }]}>Primary targets count 1.0 set credit and assisting targets count 0.5. Logged load × reps is shown separately; neither chart estimates maximum strength.</AppText>
        </Card>
      </> : data && activeChartMuscle && data.workouts.length > 0 ? <StatePanel title="Log 2 sessions to see a trend" body={muscleChartSessionCount === 1 ? 'One completed session is saved as your baseline. Complete another session to compare weekly muscle work.' : `Train ${muscleGroupLabel(activeChartMuscle)} in two sessions to compare weekly muscle work.`} /> : null}
      {data?.muscleTrends.length ? <>
        <SectionHeading title="Muscle-group coverage" detail="Completed training-set credits by muscle" />
        <Card>
          {data.volumeDropFlags.length ? <View style={styles.volumeFlags}>
            {data.volumeDropFlags.map((flag) => <View key={flag.muscleGroup} style={[styles.volumeFlag, { backgroundColor: colors.warningSoft }]}>
              <AppText style={{ color: colors.warning, fontWeight: '700' }}>{flag.label}: possible deload or missed week</AppText>
              <AppText style={{ color: colors.textMuted }}>{formatWork(flag.currentWorkKg)} in the last completed week versus a {formatWork(flag.fourWeekAverageWorkKg)} four-week average. This is logged work information, not a plan change.</AppText>
            </View>)}
          </View> : null}
          <View style={styles.muscleGrid}>
            {(showAllMuscles ? data.muscleTrends : data.muscleTrends.slice(0, 6)).map((trend) => (
              <MuscleTrendCard key={trend.muscleGroup} trend={trend} recentWeekCount={Math.min(4, data.weeks.length)} />
            ))}
          </View>
          {data.muscleTrends.length > 6 ? <Button label={showAllMuscles ? 'Show main areas' : `Show all ${data.muscleTrends.length} areas`} onPress={() => setShowAllMuscles((value) => !value)} variant="quiet" /> : null}
          <AppText style={[styles.chartNote, { color: colors.textMuted }]}>One primary training set counts as 1.0; each tagged assisting muscle counts as 0.5. Working, failure and drop sets count; warm-ups do not. Exercise angles stay in the log, while related regions are pooled for planning.</AppText>
          <Button label="Explain this month" onPress={() => router.push({ pathname: '/wellness', params: { trainingReview: '1' } } as never)} variant="secondary" />
        </Card>
      </> : null}
      </> : null}
      {trainingView === 'history' ? <>
      {data?.workouts.length ? <>
        <SectionHeading title="Workout history" detail={`${filteredHistory.length} matching saved session${filteredHistory.length === 1 ? '' : 's'}`} />
        <Card style={{ backgroundColor: colors.surfaceMuted }}>
          <Field label="Find a workout or exercise" value={historyQuery} onChangeText={setHistoryQuery} placeholder="Try push, cable row, chest…" returnKeyType="search" />
          {historyMuscles.length ? <View style={styles.historyFilters}>
            <Pill label="All muscles" active={historyMuscle == null} onPress={() => setHistoryMuscle(null)} />
            {visibleHistoryMuscles.map((group) => <Pill key={group} label={muscleGroupLabel(group)} active={historyMuscle === group} onPress={() => setHistoryMuscle(group)} />)}
          </View> : null}
          <View style={styles.historyFilterActions}>
            {historyMuscles.length > 7 ? <Button label={showAllHistoryMuscles ? 'Show fewer muscles' : `Show all ${historyMuscles.length} muscles`} onPress={() => setShowAllHistoryMuscles((value) => !value)} variant="quiet" /> : null}
            {filterActive ? <Button label="Clear filters" onPress={() => { setHistoryQuery(''); setHistoryMuscle(null); }} variant="quiet" /> : null}
          </View>
        </Card>
      </> : null}
      {historyGroups.map((group) => (
        <View key={group.month} style={styles.historyMonth}>
          <SectionHeading title={formatHistoryMonth(group.month)} detail={`${group.workouts.length} session${group.workouts.length === 1 ? '' : 's'}`} />
          <View style={styles.list}>
            {group.workouts.map((workout) => (
              <Link key={workout.id} href={{ pathname: '/workouts/[id]', params: { id: workout.id } }} asChild>
                <Pressable accessibilityLabel={`Open ${workout.title} from ${formatShortDate(workout.completedAt ?? workout.performedOn)}`} style={({ pressed }) => pressed && styles.pressed}>
                  <Card>
                    <View style={styles.row}><AppText style={styles.title}>{workout.title}</AppText><AppText style={{ color: colors.textMuted }}>{formatShortDate(workout.completedAt ?? workout.performedOn)}{workout.completedAt ? ` · ${formatTime(workout.completedAt)}` : ''}</AppText></View>
                    <AppText style={{ color: colors.textMuted }}>{workout.exerciseCount} exercise{workout.exerciseCount === 1 ? '' : 's'} · {workout.setCount} sets · {formatWork(workout.totalVolumeKg)}</AppText>
                    {workout.exerciseNames.length ? <AppText style={[styles.exerciseNames, { color: colors.textMuted }]}>{workout.exerciseNames.join(' · ')}</AppText> : null}
                    {workout.muscleGroups.length ? <View style={styles.workoutTags}>{workout.muscleGroups.slice(0, 5).map((groupName) => <Pill key={groupName} label={muscleGroupLabel(groupName)} />)}</View> : null}
                  </Card>
                </Pressable>
              </Link>
            ))}
          </View>
        </View>
      ))}
      {data?.workouts.length && filteredHistory.length === 0 ? <StatePanel title="No matching sessions" body="Try another workout name, exercise, or muscle filter." actionLabel="Clear filters" onAction={() => { setHistoryQuery(''); setHistoryMuscle(null); }} /> : null}
      {!filterActive && visibleHistory.length < filteredHistory.length ? <Button label={`Load ${Math.min(12, filteredHistory.length - visibleHistory.length)} older sessions`} onPress={() => setVisibleHistoryCount((count) => count + 12)} variant="secondary" /> : null}
      </> : null}
    </Screen>
  );
}

function ChartRangePicker({ value, onChange }: { value: ProgressChartRange; onChange: (value: ProgressChartRange) => void }) {
  return (
    <View accessibilityRole="tablist" accessibilityLabel="Chart time range" style={styles.rangePicker}>
      {PROGRESS_CHART_RANGES.map((range) => <Pill key={range} label={`${range} weeks`} active={value === range} onPress={() => onChange(range)} />)}
    </View>
  );
}

function MuscleWeeklyCharts({
  muscleGroup,
  points,
  targetSetCredits,
}: {
  muscleGroup: string;
  points: MuscleWeeklyTrendPoint[];
  targetSetCredits: number | null;
}) {
  const { colors } = useJienTheme();
  const { width } = useWindowDimensions();
  const chartWidth = Math.max(520, width - spacing.xl * 4, points.length * 28);
  const latest = points.at(-1);
  return (
    <View style={styles.chartStack}>
      <View style={styles.metricChart}>
        <SectionHeading
          title="Weekly training-set credits"
          detail={targetSetCredits == null ? 'No programme target set' : `Programme target ${formatSetEquivalents(targetSetCredits)} per week`}
        />
        <MetricBarChart
          accessibilityLabel={`${muscleGroupLabel(muscleGroup)} weekly training-set credits over ${points.length} weeks`}
          chartWidth={chartWidth}
          points={points}
          value={(point) => point.setCredits}
          target={targetSetCredits}
          barColor={colors.accent}
        />
        <AppText style={[styles.metricSummary, { color: colors.textMuted }]}>Latest week: {formatSetEquivalents(latest?.setCredits ?? 0)} set credits</AppText>
      </View>
      <View style={styles.metricChart}>
        <SectionHeading title="Weekly volume" detail="Completed load × reps" />
        <MetricBarChart
          accessibilityLabel={`${muscleGroupLabel(muscleGroup)} weekly logged volume over ${points.length} weeks`}
          chartWidth={chartWidth}
          points={points}
          value={(point) => point.volumeKg}
          target={null}
          barColor={colors.wood}
        />
        <AppText style={[styles.metricSummary, { color: colors.textMuted }]}>Latest week: {formatWork(latest?.volumeKg ?? 0)}</AppText>
      </View>
    </View>
  );
}

function MetricBarChart({
  accessibilityLabel,
  chartWidth,
  points,
  value,
  target,
  barColor,
}: {
  accessibilityLabel: string;
  chartWidth: number;
  points: MuscleWeeklyTrendPoint[];
  value: (point: MuscleWeeklyTrendPoint) => number;
  target: number | null;
  barColor: string;
}) {
  const { colors } = useJienTheme();
  const values = points.map(value);
  const maximum = Math.max(1, target ?? 0, ...values);
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));
  const targetTop = target == null ? null : 116 - target / maximum * 116;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChartContent}>
      <View accessibilityLabel={accessibilityLabel} style={[styles.metricBarPlot, { width: chartWidth }]}>
        {targetTop == null ? null : <View accessibilityLabel={`Programme target band at ${formatSetEquivalents(target!)} set credits`} style={[styles.targetBand, { backgroundColor: colors.warningSoft, borderColor: colors.warning, top: targetTop }]} />}
        {points.map((point, index) => {
          const amount = values[index] ?? 0;
          return (
            <View key={point.week} style={styles.metricBarColumn}>
              <View style={[styles.metricBarTrack, { backgroundColor: colors.surfaceMuted }]}>
                <View style={[styles.metricBar, { height: amount ? `${Math.max(4, amount / maximum * 100)}%` : 0, backgroundColor: barColor }]} />
              </View>
              <AppText style={[styles.axisLabel, { color: colors.textMuted }]}>{index % labelEvery === 0 || index === points.length - 1 ? formatWeek(point.week) : ''}</AppText>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  trainingTools: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  recentRow: { minHeight: 64, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  viewSwitcher: { alignSelf: 'flex-start', flexDirection: 'row', gap: spacing.xs, borderRadius: radii.pill, padding: spacing.xxs },
  list: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  upcomingFooter: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { ...typography.bodyLarge, fontWeight: '700', flex: 1 },
  flex: { flex: 1 },
  progressCard: { padding: spacing.lg },
  advisoryCard: { padding: spacing.lg, gap: spacing.sm },
  advisoryTitle: { ...typography.section, fontWeight: '700', letterSpacing: -0.4 },
  advisoryFocus: { gap: spacing.xxs },
  advisoryRow: { minHeight: 56, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.xs },
  kicker: { ...typography.caption, fontWeight: '700', letterSpacing: 0.6 },
  progressValue: { ...typography.display, fontWeight: '700', letterSpacing: -0.7 },
  exerciseProgressList: { gap: spacing.xs, marginTop: spacing.xs },
  exerciseHistoryRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.xs },
  exerciseHistoryEnd: { alignItems: 'flex-end' },
  comparisonGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  comparisonMetric: { flexGrow: 1, flexBasis: 220, minWidth: 180, borderRadius: radii.control, padding: spacing.md },
  comparisonLabel: { ...typography.caption, fontWeight: '700' },
  comparisonValue: { ...typography.bodyLarge, fontWeight: '700', fontVariant: ['tabular-nums'] },
  exerciseWork: { ...typography.caption, fontVariant: ['tabular-nums'] },
  volumeFlags: { gap: spacing.xs },
  volumeFlag: { borderRadius: radii.control, padding: spacing.sm, gap: spacing.xxs },
  muscleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  muscleCard: { flexGrow: 1, flexBasis: 250, minWidth: 220, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, gap: spacing.sm },
  muscleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  muscleMetric: { ...typography.section, fontWeight: '700', fontVariant: ['tabular-nums'] },
  muscleBars: { gap: spacing.xs },
  muscleBarRow: { gap: spacing.xxs },
  muscleBarLabel: { ...typography.caption, fontVariant: ['tabular-nums'] },
  workoutTags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs },
  exerciseNames: { ...typography.caption },
  historyFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  historyFilterActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  historyMonth: { gap: spacing.sm },
  rangePicker: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  muscleChartFilters: { gap: spacing.xs, paddingVertical: spacing.xxs },
  chartStack: { gap: spacing.lg },
  metricChart: { gap: spacing.xs },
  horizontalChartContent: { minWidth: '100%' },
  metricBarPlot: { height: 146, flexDirection: 'row', alignItems: 'flex-end', paddingTop: spacing.sm, position: 'relative' },
  metricBarColumn: { flex: 1, minWidth: 22, alignItems: 'center', justifyContent: 'flex-end', gap: spacing.xxs, zIndex: 1 },
  metricBarTrack: { width: '64%', minWidth: 8, maxWidth: 28, height: 116, borderRadius: radii.compact, justifyContent: 'flex-end', overflow: 'hidden' },
  metricBar: { width: '100%', minHeight: 0, borderRadius: radii.compact },
  targetBand: { position: 'absolute', left: 0, right: 0, height: 6, borderTopWidth: 1, borderBottomWidth: 1, opacity: 0.75, zIndex: 2 },
  axisLabel: { ...typography.caption, height: 20, minWidth: 28, textAlign: 'center', fontVariant: ['tabular-nums'] },
  metricSummary: { ...typography.caption, fontVariant: ['tabular-nums'] },
  trendPlot: { minHeight: 172, flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs, paddingTop: spacing.lg },
  trendColumn: { flex: 1, minWidth: 36, alignItems: 'center', justifyContent: 'flex-end', gap: spacing.xs },
  trendValue: { ...typography.caption, fontWeight: '700', fontVariant: ['tabular-nums'] },
  trendTrack: { width: '72%', maxWidth: 56, minWidth: 20, height: 112, borderRadius: radii.compact, justifyContent: 'flex-end', overflow: 'hidden' },
  trendBar: { width: '100%', minHeight: spacing.xs, borderRadius: radii.compact },
  trendWeek: { ...typography.caption, fontVariant: ['tabular-nums'] },
  chartNote: { ...typography.caption },
  pressed: { opacity: 0.68 },
});

function formatPercent(value: number): string {
  const rounded = Math.abs(value) < 10 ? value.toFixed(1) : Math.round(value).toString();
  return `${value > 0 ? '+' : ''}${rounded}%`;
}

function MuscleTrendCard({ trend, recentWeekCount }: { trend: MuscleGroupTrend; recentWeekCount: number }) {
  const { colors } = useJienTheme();
  const maximumSets = Math.max(trend.currentSetEquivalents, trend.previousSetEquivalents, 1);
  const tone = trend.status === 'down' || trend.status === 'inactive'
    ? colors.warning
    : trend.status === 'up' || trend.status === 'new'
      ? colors.success
      : colors.accent;
  return (
    <View style={[styles.muscleCard, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}>
      <View style={styles.muscleHeader}>
        <AppText style={styles.title}>{trend.label}</AppText>
        <AppText style={{ color: tone, fontWeight: '700' }}>{muscleStatusLabel(trend)}</AppText>
      </View>
      <View>
        <AppText style={styles.muscleMetric}>{formatSetEquivalents(trend.currentSetEquivalents)}</AppText>
        <AppText style={{ color: colors.textMuted }}>training-set credits · {trend.activeWeeks}/{recentWeekCount} weeks</AppText>
      </View>
      <View style={styles.muscleBars}>
        <View style={styles.muscleBarRow}>
          <AppText style={[styles.muscleBarLabel, { color: colors.textMuted }]}>Previous {formatSetEquivalents(trend.previousSetEquivalents)}</AppText>
          <ProgressBar value={trend.previousSetEquivalents / maximumSets} color={colors.wood} />
        </View>
        <View style={styles.muscleBarRow}>
          <AppText style={[styles.muscleBarLabel, { color: colors.textMuted }]}>Latest {formatSetEquivalents(trend.currentSetEquivalents)}</AppText>
          <ProgressBar value={trend.currentSetEquivalents / maximumSets} color={tone} />
        </View>
      </View>
      <AppText style={{ color: colors.textMuted }}>{trend.setChangePercent == null ? 'New set baseline' : `${formatPercent(trend.setChangePercent)} set credits versus prior logged week`}</AppText>
    </View>
  );
}

function muscleStatusLabel(trend: MuscleGroupTrend): string {
  if (trend.status === 'new') return 'New baseline';
  if (trend.status === 'up') return 'More sets';
  if (trend.status === 'down') return 'Down 20%+';
  if (trend.status === 'inactive') return 'Not this week';
  if (trend.status === 'partial') return 'Week in progress';
  return 'Steady';
}

function formatSetEquivalents(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatWork(value: number): string {
  return `${Math.round(value).toLocaleString()} kg·reps`;
}

function WeeklyWorkTrend({ weeks }: { weeks: WeeklyVolume[] }) {
  const { colors } = useJienTheme();
  const recent = weeks.slice(-6);
  const maximum = Math.max(...recent.map((week) => week.totalKg), 1);
  return (
    <View accessibilityLabel={`Training work over ${recent.length} logged week${recent.length === 1 ? '' : 's'}`} style={styles.trendPlot}>
      {recent.map((week, index) => {
        const ratio = week.totalKg / maximum;
        const active = index === recent.length - 1;
        return (
          <View key={week.week} style={styles.trendColumn}>
            <AppText style={[styles.trendValue, { color: active ? colors.accent : colors.textMuted }]}>{formatCompactWork(week.totalKg)}</AppText>
            <View style={[styles.trendTrack, { backgroundColor: colors.surfaceRaised }]}>
              <View style={[styles.trendBar, { height: `${Math.max(8, ratio * 100)}%`, backgroundColor: active ? colors.accent : colors.accentSoft }]} />
            </View>
            <AppText style={[styles.trendWeek, { color: active ? colors.text : colors.textMuted }]}>{formatWeek(week.week)}</AppText>
          </View>
        );
      })}
    </View>
  );
}

function formatCompactWork(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(value));
}

function formatWeek(value: string): string {
  const week = value.split('-W')[1];
  return week ? `W${Number(week)}` : value;
}

function formatHistoryMonth(value: string): string {
  const [year, month] = value.split('-').map(Number);
  if (!year || !month) return value;
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
}

function MuscleAdvisoryCard({ advisory, onPlan, onLog }: { advisory: MuscleGroupAdvisory; onPlan: () => void; onLog: () => void }) {
  const { colors } = useJienTheme();
  const headline = advisory.status === 'focus'
    ? 'Muscle focus'
    : advisory.status === 'recovery'
      ? 'Review recovery'
      : advisory.status === 'covered'
        ? 'Coverage reached'
        : 'Training week needed';
  const detail = advisory.status === 'focus'
    ? `${formatFocusNames(advisory.focus.map((item) => item.label))}: furthest below your ${advisory.baselineWeekCount}-week set-credit average and were not trained in the last 48 hours.`
    : advisory.status === 'recovery'
      ? 'Use your current soreness, joint status, and recovery before repeating them. No load or set change is applied automatically.'
      : advisory.status === 'covered'
        ? `Every recently trained muscle is at or above its ${advisory.baselineWeekCount}-week set-credit average.`
        : 'The guidance needs at least one completed calendar week. Exercise-specific load and rep suggestions remain available now.';
  return (
    <Card style={[styles.advisoryCard, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
      <AppText style={[styles.kicker, { color: colors.accent }]}>NEXT WORKOUT</AppText>
      <AppText style={styles.advisoryTitle}>{headline}</AppText>
      <AppText style={{ color: colors.textMuted }}>{detail}</AppText>
      {advisory.focus.length ? <View style={styles.advisoryFocus}>
        {advisory.focus.map((item) => (
          <View key={item.muscleGroup} style={[styles.advisoryRow, { borderTopColor: colors.border }]}>
            <View style={styles.flex}><AppText style={{ fontWeight: '700' }}>{item.label}</AppText><AppText style={{ color: colors.textMuted }}>{formatSetEquivalents(item.currentSetCredits)} this week · {formatSetEquivalents(item.baselineSetCredits)} usual</AppText></View>
            <AppText style={{ color: item.trainedWithin48Hours ? colors.warning : colors.accent, fontWeight: '700' }}>{item.trainedWithin48Hours ? 'Trained recently' : `${formatSetEquivalents(item.remainingSetCredits)} sets behind`}</AppText>
          </View>
        ))}
      </View> : null}
      <View style={styles.trainingTools}>
        <Button label={advisory.status === 'focus' ? 'Plan from this focus' : 'Plan next workout'} onPress={onPlan} variant="secondary" />
        <Button accessibilityLabel="Log workout from muscle guidance" label="Log workout" onPress={onLog} variant="quiet" />
      </View>
      <AppText style={[styles.chartNote, { color: colors.textMuted }]}>Muscle guidance uses set credits, not cross-exercise weight totals. Primary targets count 1.0 and assisting targets 0.5.</AppText>
    </Card>
  );
}

function formatFocusNames(labels: string[]): string {
  if (labels.length <= 1) return labels[0] ?? 'your usual muscle groups';
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels[0]}, ${labels[1]}, and ${labels[2]}`;
}
