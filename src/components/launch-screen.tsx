import { StyleSheet, View } from 'react-native';

import { radii, spacing } from '@/theme/tokens';

export function LaunchScreen() {
  return (
    <View style={styles.launch} accessibilityRole="progressbar" accessibilityLabel="Opening JIEN">
      <img src="/icons/icon-192.png" alt="" width={72} height={72} style={{ borderRadius: radii.card }} />
      <span className="launch-brand">JIEN</span>
    </View>
  );
}

const styles = StyleSheet.create({
  launch: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
});
