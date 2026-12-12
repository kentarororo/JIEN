import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Button, Card, Pill } from '@/components/ui';
import { buildEconomyRice, ECONOMY_RICE_BASES, ECONOMY_RICE_DISHES } from '@/data/singapore-food-estimates';
import type { FoodCatalogItem } from '@/lib/db';
import { spacing, useJienTheme } from '@/theme';

export function EconomyRiceBuilder({ onAdd }: { onAdd: (food: FoodCatalogItem) => void }) {
  const { colors } = useJienTheme();
  const [open, setOpen] = useState(false);
  const [baseId, setBaseId] = useState(ECONOMY_RICE_BASES[0]!.id);
  const [dishIds, setDishIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const result = buildEconomyRice(baseId, dishIds);
  const toggleDish = (id: string) => {
    setError(null);
    if (dishIds.includes(id)) setDishIds(dishIds.filter((item) => item !== id));
    else if (dishIds.length < 3) setDishIds([...dishIds, id]);
    else setError('Three dishes selected. Remove one before adding another.');
  };
  return <Card>
    <Button label={open ? 'Close economy rice builder' : 'Build economy rice'} expanded={open} onPress={() => setOpen(!open)} variant="secondary" />
    {open ? <>
      <AppText>Rice portion</AppText>
      <View style={styles.options}>{ECONOMY_RICE_BASES.map((item) => <Pill key={item.id} label={item.name} active={baseId === item.id} onPress={() => setBaseId(item.id)} />)}</View>
      <AppText>Choose 1–3 dishes ({dishIds.length}/3)</AppText>
      <View style={styles.options}>{ECONOMY_RICE_DISHES.map((item) => <Pill key={item.id} label={item.name} active={dishIds.includes(item.id)} onPress={() => toggleDish(item.id)} />)}</View>
      <View accessibilityLiveRegion="polite">
        <AppText>{result.ok ? `${Math.round(result.food.caloriesKcal)} kcal · P ${result.food.proteinG} · C ${result.food.carbohydrateG} · F ${result.food.fatG}` : result.message}</AppText>
      </View>
      <AppText style={{ color: colors.textMuted }}>JIEN estimate (SG). Rice: {ECONOMY_RICE_BASES.find((item) => item.id === baseId)?.servingUnit}. Each dish is one scoop or piece. Adjust the plate after adding.</AppText>
      {error ? <AppText accessibilityRole="alert" style={{ color: colors.danger }}>{error}</AppText> : null}
      <Button label="Add economy rice to meal" disabled={!result.ok} onPress={() => {
        if (!result.ok) return;
        onAdd({ ...result.food, barcode: null, confidence: null });
        setDishIds([]); setError(null); setOpen(false);
      }} />
    </> : null}
  </Card>;
}

const styles = StyleSheet.create({
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
