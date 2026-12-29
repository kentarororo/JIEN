import { Pressable, ScrollView, StyleSheet, Text, useColorScheme } from 'react-native';
import { resolveTheme, spacing, typography } from '@/theme/tokens';
import { pressedFeedback } from './ui';

const notice: string = require('../../docs/legal/privacy-notice.md');

export function PrivacyNotice({ close }: { close: () => void }) {
  const { colors } = resolveTheme(useColorScheme());
  return (
    <ScrollView style={{ backgroundColor: colors.canvas }} contentContainerStyle={styles.page}>
      <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [styles.back, pressed && pressedFeedback]}>
        <Text style={[styles.link, { color: colors.accent }]}>Back</Text>
      </Pressable>
      {notice.trim().split(/\r?\n\s*\r?\n/).map(block => (
        <Text key={block} accessibilityRole={block.startsWith('#') ? 'header' : undefined}
          style={[typography.body, { color: colors.text }, block.startsWith('# ') && styles.title, block.startsWith('## ') && styles.section]}>
          {block.replace(/^#+ /, '')}
        </Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: spacing.xl, gap: spacing.md },
  title: { ...typography.title, fontWeight: '700' },
  section: { ...typography.section, fontWeight: '600', marginTop: spacing.sm },
  link: { ...typography.body, fontWeight: '600' },
  back: { minHeight: 44, justifyContent: 'center' },
});
