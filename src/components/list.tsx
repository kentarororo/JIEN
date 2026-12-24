import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';
import { Children, isValidElement, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText, Button } from '@/components/ui';
import { dividerInset, LIST_ICON_BOX, listRowAccessibilityLabel, withDividers } from '@/lib/ui/list-model';
import { controls, radii, spacing, typography, useJienTheme } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

/**
 * A rounded, inset group of rows separated by hairline dividers, like iOS Settings
 * and Health. The header is a quiet sentence-case heading; the footer is a short note
 * under the group. Rows are `ListRow`s or any other element; falsy children are skipped.
 */
export function ListGroup({
  header,
  footer,
  withIcons = false,
  children,
}: PropsWithChildren<{ header?: string; footer?: ReactNode; withIcons?: boolean }>) {
  const { colors } = useJienTheme();
  const rows = Children.toArray(children).filter((child) => isValidElement(child));
  const inset = dividerInset(withIcons);
  return (
    <View style={styles.group}>
      {header ? <AppText role="heading" aria-level={2} style={[styles.groupHeader, { color: colors.textMuted }]}>{header}</AppText> : null}
      {rows.length ? (
        <View style={[styles.groupBody, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {withDividers(rows, (index) => (
            <View key={`divider-${index}`} style={[styles.divider, { marginLeft: inset, backgroundColor: colors.border }]} />
          ))}
        </View>
      ) : null}
      {footer ? (typeof footer === 'string'
        ? <AppText style={[styles.groupFooter, { color: colors.textMuted }]}>{footer}</AppText>
        : <View style={styles.groupFooterSlot}>{footer}</View>) : null}
    </View>
  );
}

export type ListRowProps = {
  title: string;
  subtitle?: string | null;
  /** Trailing value, such as the current choice or a status. */
  value?: string | null;
  icon?: IconName;
  /** Shows a trailing chevron for rows that open another screen or sheet. */
  chevron?: boolean;
  /** Trailing control, such as a Switch. Rows with an accessory are not pressable themselves. */
  accessory?: ReactNode;
  /** For choice rows: shows a trailing checkmark and announces the row as a radio. */
  selected?: boolean;
  tone?: 'default' | 'accent' | 'danger' | 'warning';
  onPress?: () => void;
  busy?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
};

/** One row of a `ListGroup`: at least 44 pt tall, with a visible pressed and focus state. */
export function ListRow({
  title,
  subtitle,
  value,
  icon,
  chevron = false,
  accessory,
  selected,
  tone = 'default',
  onPress,
  busy = false,
  disabled = false,
  accessibilityLabel,
}: ListRowProps) {
  const { colors } = useJienTheme();
  const [focused, setFocused] = useState(false);
  const titleColor = tone === 'accent' ? colors.accent : tone === 'danger' ? colors.danger : tone === 'warning' ? colors.warning : colors.text;
  const subtitleColor = tone === 'warning' ? colors.warning : colors.textMuted;
  const isChoice = selected !== undefined;

  const content = (
    <>
      {icon ? (
        <View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
          <Ionicons name={icon} size={18} color={tone === 'danger' ? colors.danger : colors.accent} />
        </View>
      ) : null}
      <View style={styles.copy}>
        <AppText style={[styles.title, { color: titleColor }]}>{title}</AppText>
        {subtitle ? <AppText style={[styles.subtitle, { color: subtitleColor }]}>{subtitle}</AppText> : null}
      </View>
      {value ? <AppText numberOfLines={1} style={[styles.value, { color: colors.textMuted }]}>{value}</AppText> : null}
      {busy ? <ActivityIndicator color={colors.accent} /> : null}
      {accessory}
      {isChoice ? <Ionicons name="checkmark" size={20} color={selected ? colors.accent : 'transparent'} /> : null}
      {chevron ? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} /> : null}
    </>
  );

  if (!onPress || accessory) {
    return <View style={styles.row}>{content}</View>;
  }

  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole={isChoice ? 'radio' : 'button'}
      accessibilityLabel={listRowAccessibilityLabel({ title, subtitle, value, accessibilityLabel })}
      aria-checked={isChoice ? selected : undefined}
      accessibilityState={isChoice ? { checked: selected, disabled: inactive } : { disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.row,
        { borderColor: focused ? colors.accent : 'transparent' },
        pressed && { backgroundColor: colors.surfaceMuted },
        inactive && styles.inactive,
      ]}
    >
      {content}
    </Pressable>
  );
}

type BarAction = {
  label: string;
  onPress: () => void;
  icon?: ComponentProps<typeof Button>['icon'];
  busy?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
};

/**
 * One primary action, and an optional secondary, pinned in thumb reach. Pass it as a
 * `Screen` footer: the footer sits outside the scroll view, above the tab bar and the
 * bottom safe area, at every width.
 */
export function StickyActionBar({ primary, secondary }: { primary: BarAction; secondary?: BarAction }) {
  return (
    <View style={styles.bar}>
      {secondary ? (
        <View style={styles.barSecondary}>
          <Button {...secondary} variant="quiet" />
        </View>
      ) : null}
      <View style={styles.barPrimary}>
        <Button {...primary} variant="primary" />
      </View>
    </View>
  );
}

/**
 * Content presented from the bottom over a dimmed backdrop. Close, a tap on the
 * backdrop, Escape on web and the Android back button all dismiss it; on web the
 * keyboard focus stays inside the sheet while it is open.
 *
 * On web the sheet appears without an animation: React Native Web only arms its
 * focus trap and Escape handling once the open animation reports that it ended.
 */
export function Sheet({
  visible,
  title,
  onClose,
  closeLabel = 'Close',
  dismissible = true,
  children,
}: PropsWithChildren<{ visible: boolean; title: string; onClose: () => void; closeLabel?: string; dismissible?: boolean }>) {
  const { colors } = useJienTheme();
  return (
    <Modal visible={visible} transparent animationType={Platform.OS === 'web' ? 'none' : 'slide'} onRequestClose={dismissible ? onClose : undefined}>
      <View style={styles.sheetOverlay}>
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          focusable={false}
          tabIndex={-1}
          disabled={!dismissible}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}
        />
        <SafeAreaView
          edges={['bottom', 'left', 'right']}
          role="dialog"
          aria-modal
          aria-label={title}
          style={[styles.sheet, { backgroundColor: colors.canvas }]}
        >
          <View style={styles.sheetHeader}>
            <AppText role="heading" aria-level={2} style={styles.sheetTitle}>{title}</AppText>
            {dismissible ? <Button label={closeLabel} onPress={onClose} variant="quiet" /> : null}
          </View>
          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.xs },
  groupHeader: { ...typography.label, fontWeight: '600', paddingHorizontal: spacing.md },
  groupBody: { borderRadius: radii.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  groupFooter: { ...typography.caption, paddingHorizontal: spacing.md },
  groupFooterSlot: { paddingHorizontal: spacing.md },
  divider: { height: StyleSheet.hairlineWidth },
  row: {
    minHeight: controls.height,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    // A transparent ring on every row keeps pressable and plain rows aligned and
    // gives keyboard focus a visible outline without shifting the row.
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: radii.control,
  },
  inactive: { opacity: 0.48 },
  icon: { width: LIST_ICON_BOX, height: LIST_ICON_BOX, borderRadius: radii.compact, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: spacing.xxs },
  title: { ...typography.body, fontWeight: '500' },
  subtitle: { ...typography.label },
  value: { ...typography.body, flexShrink: 1, maxWidth: '50%', textAlign: 'right' },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  barSecondary: { flexGrow: 0, flexShrink: 1 },
  barPrimary: { flexGrow: 1, flexBasis: 160 },
  sheetOverlay: { flex: 1, justifyContent: 'flex-end', paddingTop: spacing.xxl },
  sheet: {
    width: '100%',
    maxWidth: 700,
    maxHeight: '100%',
    alignSelf: 'center',
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    overflow: 'hidden',
    flexShrink: 1,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  sheetTitle: { ...typography.section, fontWeight: '700', flexShrink: 1 },
  sheetScroll: { flexShrink: 1 },
  sheetContent: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
});
