import type { PropsWithChildren } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View, type DimensionValue, type TextProps, type TextStyle, type ViewStyle } from 'react-native';

import { useReducedMotion } from '@/hooks/use-reduced-motion';
import {
  entranceDuration,
  entranceOffset,
  motionDurations,
  screenEntrance,
  shouldAnimateNumber,
  type ScreenEntrance,
} from '@/lib/ui/motion';
import { radii, spacing, useJienTheme } from '@/theme';

import { AppText } from './ui';

// On the web, motion runs as CSS animations rather than JavaScript frames:
// the browser keeps them smooth, they never leave a value half-way when the
// page is busy or its clock is held, and text is always the final value.
const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';

function webAnimation(keyframes: Record<string, { opacity?: number; transform?: string }>, durationMs: number, iteration: 'once' | 'infinite' = 'once'): ViewStyle & TextStyle {
  return {
    animationKeyframes: [keyframes],
    animationDuration: `${durationMs}ms`,
    animationTimingFunction: iteration === 'infinite' ? 'ease-in-out' : EASE_OUT,
    animationIterationCount: iteration === 'infinite' ? 'infinite' : 1,
    animationDirection: iteration === 'infinite' ? 'alternate' : 'normal',
  } as unknown as ViewStyle & TextStyle;
}

const NUMBER_SETTLE_OFFSET = 6;
// React Native Web only compiles keyframes from StyleSheet.create, not inline.
const webMotion = StyleSheet.create({
  numberSettle: webAnimation({
    '0%': { opacity: 0.35, transform: `translateY(${NUMBER_SETTLE_OFFSET}px)` },
    '100%': { opacity: 1, transform: 'translateY(0px)' },
  }, motionDurations.number),
  skeletonPulse: webAnimation({ '0%': { opacity: 1 }, '100%': { opacity: 0.55 } }, motionDurations.skeleton / 2, 'infinite'),
});

const defaultFormat = (value: number) => Math.round(value).toLocaleString();

/**
 * A big number that settles onto its new value after a log instead of
 * snapping. The text is always the real value; only its arrival moves. First
 * render and reduced motion show it still.
 */
export function AnimatedNumber({
  value,
  format = defaultFormat,
  style,
  ...textProps
}: TextProps & { value: number; format?: (value: number) => string }) {
  const reduceMotion = useReducedMotion();
  const previous = useRef<number | null>(null);
  const [change, setChange] = useState(0);
  const progress = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const from = previous.current;
    previous.current = value;
    if (!shouldAnimateNumber(from, value, reduceMotion)) return;
    setChange((count) => count + 1);
    if (Platform.OS === 'web') return;
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: motionDurations.number, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [progress, reduceMotion, value]);

  if (Platform.OS === 'web') {
    // A new key replays the settle animation for each change.
    return <AppText key={change} {...textProps} style={[style, change > 0 && !reduceMotion ? webMotion.numberSettle : null]}>{format(value)}</AppText>;
  }
  return (
    <Animated.View style={{
      opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
      transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [NUMBER_SETTLE_OFFSET, 0] }) }],
    }}>
      <AppText {...textProps} style={style}>{format(value)}</AppText>
    </Animated.View>
  );
}

function useNativeSkeletonPulse(reduceMotion: boolean) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (Platform.OS === 'web' || reduceMotion) {
      opacity.setValue(1);
      return undefined;
    }
    const half = motionDurations.skeleton / 2;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.55, duration: half, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: half, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [opacity, reduceMotion]);
  return opacity;
}

function Bone({ width = '100%', height, radius = radii.compact, color }: { width?: DimensionValue; height: number; radius?: number; color: string }) {
  return <View style={{ width, height, borderRadius: radius, backgroundColor: color }} />;
}

export type SkeletonLayout = 'today' | 'food' | 'train' | 'wellness';

/**
 * A placeholder shaped like the screen it stands in for, so nothing jumps when
 * the data arrives. Screen readers hear one "Loading …" label instead of the
 * shapes.
 */
export function ScreenSkeleton({ layout, label }: { layout: SkeletonLayout; label: string }) {
  const { colors } = useJienTheme();
  const reduceMotion = useReducedMotion();
  const nativeOpacity = useNativeSkeletonPulse(reduceMotion);
  const bone = colors.surfaceMuted;
  const rows = layout === 'food' ? 4 : 3;
  const pulse = Platform.OS === 'web' ? (reduceMotion ? null : webMotion.skeletonPulse) : { opacity: nativeOpacity };
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      aria-busy
      style={[styles.skeleton, pulse]}
    >
      {layout === 'today' || layout === 'wellness' ? (
        <View style={styles.titleBlock}>
          <Bone width={140} height={16} color={bone} />
          <Bone width={200} height={36} color={bone} />
        </View>
      ) : null}
      {layout === 'train' ? (
        <View style={styles.segmented}>
          <Bone width="50%" height={44} radius={radii.pill} color={bone} />
          <Bone width="50%" height={44} radius={radii.pill} color={bone} />
        </View>
      ) : null}
      <View style={[styles.group, { backgroundColor: colors.surface }]}>
        <Bone width={layout === 'train' ? 160 : 120} height={layout === 'train' ? 22 : 40} color={bone} />
        <Bone height={8} radius={radii.pill} color={bone} />
        <View style={styles.statRow}>
          <View style={styles.stat}><Bone width="70%" height={14} color={bone} /><Bone width="50%" height={22} color={bone} /></View>
          <View style={styles.stat}><Bone width="70%" height={14} color={bone} /><Bone width="50%" height={22} color={bone} /></View>
          <View style={styles.stat}><Bone width="70%" height={14} color={bone} /><Bone width="50%" height={22} color={bone} /></View>
        </View>
      </View>
      <View style={[styles.group, styles.list, { backgroundColor: colors.surface }]}>
        {Array.from({ length: rows }, (_, index) => (
          <View key={index} style={[styles.row, index > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
            <View style={styles.rowCopy}>
              <Bone width={index % 2 ? '55%' : '70%'} height={16} color={bone} />
              <Bone width="35%" height={12} color={bone} />
            </View>
            <Bone width={48} height={16} color={bone} />
          </View>
        ))}
      </View>
    </Animated.View>
  );
}

export type FocusNavigation = {
  addListener: (event: 'focus' | 'blur', callback: () => void) => () => void;
  canGoBack: () => boolean;
  isFocused: () => boolean;
};

function entranceAnimation(entrance: Exclude<ScreenEntrance, 'none'>): ViewStyle & TextStyle {
  const offset = entranceOffset(entrance);
  return webAnimation({
    '0%': { opacity: offset.opacity, transform: `translate(${offset.x}px, ${offset.y}px)` },
    '100%': { opacity: 1, transform: 'translate(0px, 0px)' },
  }, entranceDuration(entrance));
}

const webEntrances = StyleSheet.create({
  push: entranceAnimation('push'),
  present: entranceAnimation('present'),
  reveal: entranceAnimation('reveal'),
});

// The presentation of the stack screen that most recently closed, so the
// screen underneath knows whether a page slid away or a sheet dropped.
let lastClosedPresentation: 'card' | 'modal' | null = null;

/**
 * Web-only stack transition. The web stack swaps screens instantly; this
 * slides a pushed screen in from the trailing edge, raises a sheet from below
 * and slides the previous screen back on Back. The animation style is removed
 * once it has run, so nothing else on the page is affected.
 */
export function WebScreenTransition({
  children,
  navigation,
  presentation,
}: PropsWithChildren<{ navigation: FocusNavigation; presentation: 'card' | 'modal' }>) {
  const reduceMotion = useReducedMotion();
  const [entrance, setEntrance] = useState<ScreenEntrance>('none');
  const focusedBefore = useRef(false);
  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;

  useLayoutEffect(() => () => { lastClosedPresentation = presentation; }, [presentation]);

  useLayoutEffect(() => {
    let clearTimer: ReturnType<typeof setTimeout> | null = null;
    const enter = () => {
      const next = screenEntrance({
        firstFocus: !focusedBefore.current,
        canGoBack: navigation.canGoBack(),
        presentation,
        closedPresentation: lastClosedPresentation,
        reduceMotion: reduceMotionRef.current,
      });
      focusedBefore.current = true;
      lastClosedPresentation = null;
      if (clearTimer) clearTimeout(clearTimer);
      setEntrance(next);
      if (next !== 'none') clearTimer = setTimeout(() => setEntrance('none'), entranceDuration(next) + 50);
    };
    // Navigation repeats focus events for a screen that never left, so only a
    // focus that follows a blur counts as coming back.
    let blurred = false;
    const unsubscribeBlur = navigation.addListener('blur', () => { blurred = true; });
    const unsubscribeFocus = navigation.addListener('focus', () => {
      if (focusedBefore.current && !blurred) return;
      blurred = false;
      enter();
    });
    if (!focusedBefore.current && navigation.isFocused()) enter();
    return () => {
      unsubscribeBlur();
      unsubscribeFocus();
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [navigation, presentation]);

  // The outer view clips the moving screen to its own bounds, so a slide never
  // widens the page or passes over the tab bar.
  return (
    <View style={styles.transitionClip}>
      <View style={[styles.transition, entrance === 'none' ? null : webEntrances[entrance]]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  skeleton: { gap: spacing.lg },
  titleBlock: { gap: spacing.xs },
  segmented: { flexDirection: 'row', gap: spacing.xs },
  group: { borderRadius: radii.card, padding: spacing.md, gap: spacing.sm },
  statRow: { flexDirection: 'row', gap: spacing.sm },
  stat: { flex: 1, gap: spacing.xs },
  list: { paddingVertical: 0, gap: 0 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  rowCopy: { flex: 1, gap: spacing.xs },
  transitionClip: { flex: 1, overflow: 'hidden' },
  transition: { flex: 1 },
});
