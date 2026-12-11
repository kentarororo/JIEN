import type { SQLiteDatabase } from 'expo-sqlite';

import { listWorkoutExportRows } from './workouts';
import type { WorkoutExportRow } from './types';

export type GoogleSheetsNutritionExportRow = {
  date: string;
  dayState: 'partial' | 'complete' | null;
  caloriesKcal: number | null;
  proteinG: number | null;
  carbohydrateG: number | null;
  fatG: number | null;
  bodyWeightKg: number | null;
};

export type GoogleSheetsExportData = {
  workouts: WorkoutExportRow[];
  nutrition: GoogleSheetsNutritionExportRow[];
};

export async function getGoogleSheetsExportData(db: SQLiteDatabase): Promise<GoogleSheetsExportData> {
  const [workouts, nutritionRows] = await Promise.all([
    listWorkoutExportRows(db),
    db.getAllAsync<{
      logged_on: string;
      day_state: 'partial' | 'complete' | null;
      calories_kcal: number | null;
      protein_g: number | null;
      carbohydrate_g: number | null;
      fat_g: number | null;
      body_weight_kg: number | null;
    }>(
      `WITH export_dates AS (
         SELECT eaten_on AS logged_on FROM meals WHERE deleted_at IS NULL
         UNION
         SELECT logged_on FROM nutrition_day_states WHERE deleted_at IS NULL
         UNION
         SELECT logged_on FROM wellness_logs
          WHERE deleted_at IS NULL AND kind = 'body_measurement' AND body_weight_kg IS NOT NULL
       ), nutrition_totals AS (
         SELECT m.eaten_on AS logged_on,
           SUM(f.calories_kcal) AS calories_kcal,
           SUM(f.protein_g) AS protein_g,
           SUM(f.carbohydrate_g) AS carbohydrate_g,
           SUM(f.fat_g) AS fat_g
         FROM meals m
         JOIN food_items f ON f.meal_id = m.id AND f.deleted_at IS NULL
         WHERE m.deleted_at IS NULL
         GROUP BY m.eaten_on
       )
       SELECT d.logged_on,
         CASE WHEN s.state IS NOT NULL THEN s.state
           WHEN t.logged_on IS NOT NULL THEN 'partial' ELSE NULL END AS day_state,
         CASE WHEN s.state IS NOT NULL THEN COALESCE(t.calories_kcal, 0)
           ELSE t.calories_kcal END AS calories_kcal,
         CASE WHEN s.state IS NOT NULL THEN COALESCE(t.protein_g, 0)
           ELSE t.protein_g END AS protein_g,
         CASE WHEN s.state IS NOT NULL THEN COALESCE(t.carbohydrate_g, 0)
           ELSE t.carbohydrate_g END AS carbohydrate_g,
         CASE WHEN s.state IS NOT NULL THEN COALESCE(t.fat_g, 0)
           ELSE t.fat_g END AS fat_g,
         (SELECT w.body_weight_kg
            FROM wellness_logs w
           WHERE w.deleted_at IS NULL
             AND w.kind = 'body_measurement'
             AND w.body_weight_kg IS NOT NULL
             AND w.logged_on = d.logged_on
           ORDER BY w.logged_at DESC, w.id DESC
           LIMIT 1) AS body_weight_kg
       FROM export_dates d
       LEFT JOIN nutrition_totals t ON t.logged_on = d.logged_on
       LEFT JOIN nutrition_day_states s ON s.logged_on = d.logged_on AND s.deleted_at IS NULL
       ORDER BY d.logged_on ASC`,
    ),
  ]);

  return {
    workouts,
    nutrition: nutritionRows.map((row) => ({
      date: row.logged_on,
      dayState: row.day_state,
      caloriesKcal: row.calories_kcal,
      proteinG: row.protein_g,
      carbohydrateG: row.carbohydrate_g,
      fatG: row.fat_g,
      bodyWeightKg: row.body_weight_kg,
    })),
  };
}
