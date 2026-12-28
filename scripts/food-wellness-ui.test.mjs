import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const food = readFileSync(new URL('../src/app/(tabs)/food.tsx', import.meta.url), 'utf8');
const wellness = readFileSync(new URL('../src/app/(tabs)/wellness.tsx', import.meta.url), 'utf8');

test('individual food writes refresh reminders and unclassified entries suppress meal-count comparisons', () => {
  const notifications = readFileSync(new URL('../src/lib/notifications/index.ts', import.meta.url), 'utf8');
  assert.match(food, /onSaved=[\s\S]*?reconcileMealGapNotification\(db\)/);
  assert.match(notifications, /daily\.meals\.some\(\(meal\) => meal\.type == null \|\| meal\.type === 'other'\)[\s\S]*?cancelMealGapNotification\(db\)/);
});

test('removing a logged food offers Undo that puts back that removal (#85)', () => {
  const entry = readFileSync(new URL('../src/components/daily-food-entry.tsx', import.meta.url), 'utf8');
  assert.match(entry, /removal = await removeDailyFoodItem\(db, food\.id\)/);
  assert.match(entry, /onSaved\(remove \? `\$\{food\.name\} removed\.`[\s\S]*?, removal\)/);
  assert.match(food, /onSaved=\{\(message, removal, move\) => \{[\s\S]*?showFoodMessage\(message, removal \? \{ kind: 'remove', removal \} : move \? \{ kind: 'move', move \} : null\)/);
  assert.match(food, /restoreDailyFoodItem\(db, undo\.removal\)/);
  assert.match(food, /\{foodMessage && undo \? <View style=\{styles\.actionRow\}>[\s\S]*?label=\{undo\.kind === 'copy' \? 'Undo copy' : 'Undo'\}/);
});

test('a logged food moves to another day in one tap, with Undo on the day (#87)', () => {
  const entry = readFileSync(new URL('../src/components/daily-food-entry.tsx', import.meta.url), 'utf8');
  assert.match(entry, /label="Move to another day"/);
  assert.match(entry, /foodMoveDays\(date, todayKey\)\.map\(\(day\) => <Pill[\s\S]*?onPress=\{busy \? undefined : \(\) => void moveTo\(day\)\}/);
  assert.match(entry, /const move = await moveDailyFoodItem\(db, food\.id, targetDate\);[\s\S]*?onSaved\(`\$\{food\.name\} moved to \$\{[^`]*\}\.`, undefined, move\)/);
  assert.match(entry, /label="Keep on this day"/);
  assert.match(food, /undoDailyFoodMove\(db, undo\.move\)/);
});

test('Food keeps logging primary while progressively disclosing nutrition detail', () => {
  // One header action (#207 AC2); Add food is the primary action in the footer, in thumb reach.
  assert.match(food, /action=\{<Button label="My foods"/);
  assert.match(food, /footer=\{!selection \? <Button label="Add food"/);
  assert.doesNotMatch(food, /Add food from header/);
  assert.match(food, /label="My foods"[\s\S]*?router\.push\('\/foods'/);
  assert.match(food, /const addFood =[\s\S]*?pathname: '\/meals\/new'/);
  assert.match(food, /listDailyFoodItems\(db, selectedDate\)/);
  assert.match(food, /data\.items\.map/);
  assert.match(food, /<DailyFoodQuickAdd/);
  assert.match(food, /<DailyFoodEntry/);
  assert.match(food, /const \[showNutritionDetails, setShowNutritionDetails\] = useState\(false\)/);
  assert.ok(
    food.indexOf('<View style={styles.macroSummary}>') < food.indexOf('{showNutritionDetails ? ('),
    'the current macro snapshot should remain visible before detailed nutrition is disclosed',
  );
  assert.match(food, /showNutritionDetails \? 'Hide nutrition details' : 'Nutrition details'/);
  assert.match(food, /expanded=\{showNutritionDetails\}/);
  assert.match(food, /<MacroCalorieSplit[\s\S]*?<Button label="Edit macro targets"/);
  assert.match(food, /\{target \? null : <Button label="Set macro targets"/, 'a day without targets offers to set them under the hero');
  assert.match(food, /retryQueuedMealPhotos/);
  assert.match(food, /discardQueuedMealPhoto/);
  assert.match(food, /label="Review latest result"[\s\S]*?variant="secondary"/);
  assert.match(food, /foodRow: \{ minHeight: 56,/);
  assert.match(food, /actionRow: \{ flexDirection: 'row', flexWrap: 'wrap'/);
  assert.doesNotMatch(food, /#[\da-fA-F]{6}/, 'screen colors must come from semantic theme tokens');
});

test('Food leads with calories logged, macros against targets, then one grouped list (#205)', () => {
  const order = [
    'style={styles.calories}',
    '<MacroLine label="Protein"',
    '<MacroLine label="Carbs"',
    '<MacroLine label="Fat"',
    '>Daily food log</AppText>',
    '<FoodRow item={item}',
    '<DailyFoodQuickAdd',
    'accessibilityLabel={`Food day status:',
  ].map((marker) => {
    const index = food.indexOf(marker);
    assert.notEqual(index, -1, `${marker} is on the Food screen`);
    return index;
  });
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'hero, macros, day list, quick add, then day status');
  assert.match(food, /foodDayMacroDisplay\(\{ label: 'Protein'[\s\S]*?targetG: target\?\.proteinG/);
  assert.match(food, /foodDayMacroDisplay\(\{ label: 'Carbs'[\s\S]*?targetG: target\?\.carbohydrateG/);
  assert.match(food, /foodDayMacroDisplay\(\{ label: 'Fat'[\s\S]*?targetG: target\?\.fatG/);
  assert.doesNotMatch(food, />[A-Z]{2,}(?: [A-Z]{2,})*</, 'no uppercase eyebrow labels');
  assert.doesNotMatch(food, /Tap an item to adjust its portion/, 'no explanatory sub-copy under the list heading');
  assert.doesNotMatch(food, /<Card>\s*<View style=\{styles\.mealRow\}>/, 'logged foods are rows in one group, not nested cards');
  assert.match(food, /index > 0 \? <View style=\{\[styles\.divider, styles\.rowDivider/, 'rows are separated by hairline dividers');
  assert.match(food, /accessibilityLabel=\{`Edit \$\{item\.name\}, \$\{Math\.round\(item\.caloriesKcal\)\} calories`\}/);
});

test('Wellness is check-in first and discloses secondary context without changing consent gates', () => {
  assert.match(wellness, /const \[showCheckInDetails, setShowCheckInDetails\] = useState\(false\)/);
  assert.match(wellness, /const \[showProgression, setShowProgression\] = useState\(false\)/);
  assert.match(wellness, /const \[showGuidance, setShowGuidance\] = useState\(trainingReview === '1'\)/);
  assert.ok(
    wellness.indexOf('<Button label="Save check-in"') < wellness.indexOf('<SectionHeading title="This week"'),
    'the local check-in action should lead the screen',
  );
  assert.match(wellness, /showCheckInDetails \? \([\s\S]*?router\.push\('\/wellness\/sleep'/);
  assert.match(wellness, /showProgression && summary\.plan\.exercises\.length/);
  assert.match(wellness, /label="Explain these steps"[\s\S]*?setShowGuidance\(true\)[\s\S]*?void ask/);
  assert.match(wellness, /showGuidance \? \([\s\S]*?aiDataConsent[\s\S]*?medicalDisclaimerAcknowledgedAt/);
  assert.match(wellness, /sendWellnessMessage\(db, text, summary\.plan, mode\)/);
  assert.match(wellness, /label="Send"[\s\S]*?variant="secondary"/);
  assert.match(wellness, /signalGrid: \{ flexDirection: 'row', flexWrap: 'wrap'/);
  assert.match(wellness, /recordRow: \{ flexDirection: 'row', flexWrap: 'wrap'/);
  assert.match(wellness, /iconWell: \{ width: 44, height: 44/);
  assert.match(wellness, /accessibilityRole="radiogroup"/);
  assert.match(wellness, /accessibilityLabel=\{`\$\{label\}, \$\{score\} of 5`\}/);
  assert.match(wellness, /expanded=\{showCheckInDetails\}/);
  assert.match(wellness, /expanded=\{showProgression\}/);
  assert.match(wellness, /expanded=\{showGuidance\}/);
  assert.doesNotMatch(wellness, /#[\da-fA-F]{6}/, 'screen colors must come from semantic theme tokens');
});
