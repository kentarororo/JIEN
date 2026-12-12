import type { SQLiteDatabase } from 'expo-sqlite';

import { SINGAPORE_FOOD_ESTIMATES } from '../../data/singapore-food-estimates.ts';
import { resolveDatabaseJournalMode } from './database-journal-mode.ts';
import { withExclusiveTransaction } from './exclusive-transaction.ts';
import { addColumnIfMissing } from './migration-utils.ts';
import { migratePrivateFoods } from './private-food-migration.ts';

export const LATEST_DATABASE_VERSION = 23;

const CORE_EXERCISES = [
  ['10000000-0000-4000-8000-000000000001', 'Machine Chest Press', 'horizontal_push', 'chest', '["triceps","front_delts"]', 'machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000002', 'Lat Pulldown', 'vertical_pull', 'lats', '["biceps","upper_back"]', 'cable', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000003', 'Seated Cable Row', 'horizontal_pull', 'upper_back', '["lats","biceps","rear_delts"]', 'cable', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000004', 'Machine Shoulder Press', 'vertical_push', 'front_delts', '["triceps","side_delts"]', 'machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000005', 'Cable Lateral Raise', 'shoulder_abduction', 'side_delts', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000006', 'Reverse Pec Deck', 'horizontal_abduction', 'rear_delts', '["middle_traps","rhomboids"]', 'machine', 12, 20, 2.5],
  ['10000000-0000-4000-8000-000000000007', 'Leg Press', 'knee_dominant', 'quads', '["glutes","adductors"]', 'machine', 8, 12, 5],
  ['10000000-0000-4000-8000-000000000008', 'Seated Leg Curl', 'knee_flexion', 'hamstrings', '[]', 'machine', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000009', 'Cable Pull-through', 'hip_hinge', 'glutes', '["hamstrings"]', 'cable', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000010', 'Cable Crunch', 'spinal_flexion', 'abs', '[]', 'cable', 12, 20, 2.5],
  ['10000000-0000-4000-8000-000000000011', 'Pallof Press', 'anti_rotation', 'core', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000012', 'Cable Curl', 'elbow_flexion', 'biceps', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000013', 'Rope Pressdown', 'elbow_extension', 'triceps', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000014', 'Standing Calf Raise', 'plantar_flexion', 'calves', '[]', 'machine', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000015', 'Pec Deck', 'horizontal_adduction', 'chest', '[]', 'machine', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000016', 'Cable Fly', 'horizontal_adduction', 'chest', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000017', 'Incline Machine Chest Press', 'incline_push', 'upper_chest', '["triceps","front_delts"]', 'machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000018', 'Assisted Dip', 'vertical_push', 'triceps', '["chest"]', 'machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000019', 'Neutral-grip Lat Pulldown', 'vertical_pull', 'lats', '["biceps","upper_back"]', 'cable', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000020', 'Chest-supported Machine Row', 'horizontal_pull', 'upper_back', '["lats","biceps","rear_delts"]', 'machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000021', 'Single-arm Cable Row', 'horizontal_pull', 'lats', '["upper_back","biceps"]', 'cable', 8, 12, 1.25],
  ['10000000-0000-4000-8000-000000000022', 'Machine High Row', 'diagonal_pull', 'upper_back', '["lats","biceps","rear_delts"]', 'machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000023', 'Straight-arm Pulldown', 'shoulder_extension', 'lats', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000024', 'Machine Lateral Raise', 'shoulder_abduction', 'side_delts', '[]', 'machine', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000025', 'Cable Rear-delt Fly', 'horizontal_abduction', 'rear_delts', '["middle_traps","rhomboids"]', 'cable', 12, 20, 1.25],
  ['10000000-0000-4000-8000-000000000026', 'Rope Face Pull', 'horizontal_abduction', 'rear_delts', '["middle_traps","lower_traps","rotator_cuff"]', 'cable', 12, 20, 1.25],
  ['10000000-0000-4000-8000-000000000027', 'Leg Extension', 'knee_extension', 'quads', '[]', 'machine', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000028', 'Lying Leg Curl', 'knee_flexion', 'hamstrings', '[]', 'machine', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000029', 'Hack Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'machine', 8, 12, 5],
  ['10000000-0000-4000-8000-000000000030', 'Smith Machine Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'smith_machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000031', 'Machine Hip Thrust', 'hip_extension', 'glutes', '["hamstrings"]', 'machine', 8, 12, 5],
  ['10000000-0000-4000-8000-000000000032', 'Cable Glute Kickback', 'hip_extension', 'glutes', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000033', 'Hip Abduction Machine', 'hip_abduction', 'hip_abductors', '["glutes"]', 'machine', 12, 20, 2.5],
  ['10000000-0000-4000-8000-000000000034', 'Hip Adduction Machine', 'hip_adduction', 'adductors', '[]', 'machine', 12, 20, 2.5],
  ['10000000-0000-4000-8000-000000000035', 'Seated Calf Raise', 'plantar_flexion', 'calves', '[]', 'machine', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000036', 'Machine Preacher Curl', 'elbow_flexion', 'biceps', '[]', 'machine', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000037', 'Rope Hammer Curl', 'elbow_flexion', 'brachialis', '["biceps","forearms"]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000038', 'Overhead Cable Triceps Extension', 'elbow_extension', 'triceps', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000039', 'Machine Triceps Dip', 'elbow_extension', 'triceps', '["chest"]', 'machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000040', 'Ab Crunch Machine', 'spinal_flexion', 'abs', '[]', 'machine', 12, 20, 2.5],
  ['10000000-0000-4000-8000-000000000041', 'Hanging Knee Raise', 'hip_flexion', 'hip_flexors', '["abs"]', 'bodyweight', 12, 20, 1],
  ['10000000-0000-4000-8000-000000000042', 'Back Extension', 'hip_hinge', 'lower_back', '["glutes","hamstrings"]', 'bodyweight', 10, 15, 2.5],
  ['10000000-0000-4000-8000-000000000043', 'Dumbbell Bench Press', 'horizontal_push', 'chest', '["triceps","front_delts"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000044', 'One-arm Dumbbell Row', 'horizontal_pull', 'lats', '["upper_back","biceps"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000045', 'Goblet Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000046', 'Dumbbell Romanian Deadlift', 'hip_hinge', 'hamstrings', '["glutes","lower_back"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000047', 'Push-up', 'horizontal_push', 'chest', '["triceps","front_delts","serratus_anterior"]', 'bodyweight', 8, 15, 1],
  ['10000000-0000-4000-8000-000000000048', 'Assisted Pull-up', 'vertical_pull', 'lats', '["biceps","upper_back"]', 'machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000049', 'Cable External Rotation', 'external_rotation', 'rotator_cuff', '["rear_delts"]', 'cable', 12, 20, 0.5],
  ['10000000-0000-4000-8000-000000000050', 'Cable Wood Chop', 'rotation', 'obliques', '["abs"]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000051', 'Dumbbell Shrug', 'scapular_elevation', 'upper_traps', '["forearms"]', 'dumbbell', 8, 15, 2],
  ['10000000-0000-4000-8000-000000000052', 'Prone Y Raise', 'scapular_upward_rotation', 'lower_traps', '["rotator_cuff","rear_delts"]', 'dumbbell', 12, 20, 1],
  ['10000000-0000-4000-8000-000000000053', 'Chest-supported Rear Row', 'scapular_retraction', 'middle_traps', '["rhomboids","rear_delts"]', 'dumbbell', 10, 15, 2],
  ['10000000-0000-4000-8000-000000000054', 'Tibialis Raise', 'dorsiflexion', 'tibialis_anterior', '[]', 'bodyweight', 12, 25, 1],
  ['10000000-0000-4000-8000-000000000055', 'Cable Serratus Punch', 'scapular_protraction', 'serratus_anterior', '[]', 'cable', 12, 20, 1.25],
  ['10000000-0000-4000-8000-000000000056', 'Standing Cable Hip Flexion', 'hip_flexion', 'hip_flexors', '["abs"]', 'cable', 10, 15, 1.25],
] as const;

export const ADDITIONAL_EXERCISES = [
  ['10000000-0000-4000-8000-000000000057', 'Barbell Back Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'barbell', 6, 10, 5],
  ['10000000-0000-4000-8000-000000000058', 'Barbell Front Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'barbell', 6, 10, 5],
  ['10000000-0000-4000-8000-000000000059', 'Barbell Bench Press', 'horizontal_push', 'chest', '["triceps","front_delts"]', 'barbell', 6, 10, 2.5],
  ['10000000-0000-4000-8000-000000000060', 'Incline Barbell Bench Press', 'incline_push', 'upper_chest', '["chest","triceps","front_delts"]', 'barbell', 6, 10, 2.5],
  ['10000000-0000-4000-8000-000000000061', 'Close-grip Barbell Bench Press', 'horizontal_push', 'triceps', '["chest","front_delts"]', 'barbell', 6, 10, 2.5],
  ['10000000-0000-4000-8000-000000000062', 'Barbell Overhead Press', 'vertical_push', 'front_delts', '["triceps","side_delts"]', 'barbell', 6, 10, 2.5],
  ['10000000-0000-4000-8000-000000000063', 'Barbell Bent-over Row', 'horizontal_pull', 'upper_back', '["lats","biceps","rear_delts"]', 'barbell', 6, 10, 2.5],
  ['10000000-0000-4000-8000-000000000064', 'Pendlay Row', 'horizontal_pull', 'upper_back', '["lats","biceps","rear_delts"]', 'barbell', 6, 10, 2.5],
  ['10000000-0000-4000-8000-000000000065', 'Conventional Deadlift', 'hip_hinge', 'glutes', '["hamstrings","quads","lower_back"]', 'barbell', 5, 8, 5],
  ['10000000-0000-4000-8000-000000000066', 'Sumo Deadlift', 'hip_hinge', 'glutes', '["quads","adductors","hamstrings"]', 'barbell', 5, 8, 5],
  ['10000000-0000-4000-8000-000000000067', 'Barbell Romanian Deadlift', 'hip_hinge', 'hamstrings', '["glutes","lower_back"]', 'barbell', 6, 10, 5],
  ['10000000-0000-4000-8000-000000000068', 'Barbell Hip Thrust', 'hip_extension', 'glutes', '["hamstrings"]', 'barbell', 8, 12, 5],
  ['10000000-0000-4000-8000-000000000069', 'Barbell Good Morning', 'hip_hinge', 'hamstrings', '["glutes","lower_back"]', 'barbell', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000070', 'Barbell Biceps Curl', 'elbow_flexion', 'biceps', '["forearms"]', 'barbell', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000071', 'EZ-bar Biceps Curl', 'elbow_flexion', 'biceps', '["brachialis","forearms"]', 'barbell', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000072', 'EZ-bar Skull Crusher', 'elbow_extension', 'triceps', '[]', 'barbell', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000073', 'Barbell Upright Row', 'vertical_pull', 'side_delts', '["upper_traps","biceps"]', 'barbell', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000074', 'Barbell Shrug', 'scapular_elevation', 'upper_traps', '["forearms"]', 'barbell', 8, 15, 5],
  ['10000000-0000-4000-8000-000000000075', 'T-bar Row', 'horizontal_pull', 'upper_back', '["lats","biceps","rear_delts"]', 'barbell', 8, 12, 5],
  ['10000000-0000-4000-8000-000000000076', 'Landmine Press', 'diagonal_push', 'front_delts', '["triceps","upper_chest","serratus_anterior"]', 'barbell', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000077', 'Incline Dumbbell Bench Press', 'incline_push', 'upper_chest', '["chest","triceps","front_delts"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000078', 'Decline Dumbbell Bench Press', 'horizontal_push', 'chest', '["triceps","front_delts"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000079', 'Dumbbell Shoulder Press', 'vertical_push', 'front_delts', '["triceps","side_delts"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000080', 'Arnold Press', 'vertical_push', 'front_delts', '["side_delts","triceps"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000081', 'Dumbbell Lateral Raise', 'shoulder_abduction', 'side_delts', '[]', 'dumbbell', 10, 15, 1],
  ['10000000-0000-4000-8000-000000000082', 'Dumbbell Front Raise', 'shoulder_flexion', 'front_delts', '[]', 'dumbbell', 10, 15, 1],
  ['10000000-0000-4000-8000-000000000083', 'Bent-over Dumbbell Reverse Fly', 'horizontal_abduction', 'rear_delts', '["middle_traps","rhomboids"]', 'dumbbell', 12, 20, 1],
  ['10000000-0000-4000-8000-000000000084', 'Dumbbell Chest Fly', 'horizontal_adduction', 'chest', '[]', 'dumbbell', 10, 15, 1],
  ['10000000-0000-4000-8000-000000000085', 'Dumbbell Pullover', 'shoulder_extension', 'lats', '["chest","serratus_anterior"]', 'dumbbell', 10, 15, 2],
  ['10000000-0000-4000-8000-000000000086', 'Dumbbell Biceps Curl', 'elbow_flexion', 'biceps', '["forearms"]', 'dumbbell', 8, 12, 1],
  ['10000000-0000-4000-8000-000000000087', 'Incline Dumbbell Curl', 'elbow_flexion', 'biceps', '[]', 'dumbbell', 10, 15, 1],
  ['10000000-0000-4000-8000-000000000088', 'Concentration Curl', 'elbow_flexion', 'biceps', '[]', 'dumbbell', 10, 15, 1],
  ['10000000-0000-4000-8000-000000000089', 'Dumbbell Hammer Curl', 'elbow_flexion', 'brachialis', '["biceps","forearms"]', 'dumbbell', 10, 15, 1],
  ['10000000-0000-4000-8000-000000000090', 'Dumbbell Overhead Triceps Extension', 'elbow_extension', 'triceps', '[]', 'dumbbell', 10, 15, 1],
  ['10000000-0000-4000-8000-000000000091', 'Dumbbell Triceps Kickback', 'elbow_extension', 'triceps', '[]', 'dumbbell', 10, 15, 1],
  ['10000000-0000-4000-8000-000000000092', 'Bulgarian Split Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000093', 'Dumbbell Walking Lunge', 'knee_dominant', 'quads', '["glutes","adductors"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000094', 'Dumbbell Reverse Lunge', 'knee_dominant', 'quads', '["glutes","adductors"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000095', 'Dumbbell Step-up', 'knee_dominant', 'quads', '["glutes","adductors"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000096', 'Dumbbell Sumo Squat', 'knee_dominant', 'glutes', '["quads","adductors"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000097', 'Single-leg Dumbbell Romanian Deadlift', 'hip_hinge', 'hamstrings', '["glutes","lower_back"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000098', 'Dumbbell Calf Raise', 'plantar_flexion', 'calves', '[]', 'dumbbell', 10, 15, 2],
  ['10000000-0000-4000-8000-000000000099', 'Dumbbell Wrist Curl', 'wrist_flexion', 'forearms', '[]', 'dumbbell', 12, 20, 1],
  ['10000000-0000-4000-8000-000000000100', 'Renegade Row', 'horizontal_pull', 'lats', '["upper_back","biceps","core"]', 'dumbbell', 8, 12, 2],
  ['10000000-0000-4000-8000-000000000101', 'Cable Chest Press', 'horizontal_push', 'chest', '["triceps","front_delts"]', 'cable', 8, 12, 1.25],
  ['10000000-0000-4000-8000-000000000102', 'Low-to-high Cable Fly', 'incline_adduction', 'upper_chest', '["chest","front_delts"]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000103', 'High-to-low Cable Fly', 'decline_adduction', 'chest', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000104', 'Single-arm Lat Pulldown', 'vertical_pull', 'lats', '["biceps"]', 'cable', 8, 12, 1.25],
  ['10000000-0000-4000-8000-000000000105', 'Wide-grip Seated Cable Row', 'horizontal_pull', 'upper_back', '["lats","biceps","rear_delts"]', 'cable', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000106', 'Cable Upright Row', 'vertical_pull', 'side_delts', '["upper_traps","biceps"]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000107', 'Cable Front Raise', 'shoulder_flexion', 'front_delts', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000108', 'Bayesian Cable Curl', 'elbow_flexion', 'biceps', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000109', 'Cable Hammer Curl', 'elbow_flexion', 'brachialis', '["biceps","forearms"]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000110', 'Single-arm Cable Pressdown', 'elbow_extension', 'triceps', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000111', 'Cable Hip Abduction', 'hip_abduction', 'hip_abductors', '["glutes"]', 'cable', 12, 20, 1.25],
  ['10000000-0000-4000-8000-000000000112', 'Cable Hip Adduction', 'hip_adduction', 'adductors', '[]', 'cable', 12, 20, 1.25],
  ['10000000-0000-4000-8000-000000000113', 'Cable Leg Curl', 'knee_flexion', 'hamstrings', '[]', 'cable', 10, 15, 1.25],
  ['10000000-0000-4000-8000-000000000114', 'Smith Machine Bench Press', 'horizontal_push', 'chest', '["triceps","front_delts"]', 'smith_machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000115', 'Smith Machine Incline Press', 'incline_push', 'upper_chest', '["chest","triceps","front_delts"]', 'smith_machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000116', 'Smith Machine Shoulder Press', 'vertical_push', 'front_delts', '["triceps","side_delts"]', 'smith_machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000117', 'Smith Machine Romanian Deadlift', 'hip_hinge', 'hamstrings', '["glutes","lower_back"]', 'smith_machine', 8, 12, 5],
  ['10000000-0000-4000-8000-000000000118', 'Smith Machine Hip Thrust', 'hip_extension', 'glutes', '["hamstrings"]', 'smith_machine', 8, 12, 5],
  ['10000000-0000-4000-8000-000000000119', 'Smith Machine Split Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'smith_machine', 8, 12, 2.5],
  ['10000000-0000-4000-8000-000000000120', 'Pendulum Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'machine', 8, 12, 5],
  ['10000000-0000-4000-8000-000000000121', 'Pull-up', 'vertical_pull', 'lats', '["biceps","upper_back"]', 'bodyweight', 6, 12, 1],
  ['10000000-0000-4000-8000-000000000122', 'Chin-up', 'vertical_pull', 'lats', '["biceps","upper_back"]', 'bodyweight', 6, 12, 1],
  ['10000000-0000-4000-8000-000000000123', 'Inverted Row', 'horizontal_pull', 'upper_back', '["lats","biceps","rear_delts"]', 'bodyweight', 8, 15, 1],
  ['10000000-0000-4000-8000-000000000124', 'Parallel-bar Dip', 'vertical_push', 'triceps', '["chest","front_delts"]', 'bodyweight', 6, 12, 1],
  ['10000000-0000-4000-8000-000000000125', 'Bodyweight Split Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'bodyweight', 10, 20, 1],
  ['10000000-0000-4000-8000-000000000126', 'Bodyweight Walking Lunge', 'knee_dominant', 'quads', '["glutes","adductors"]', 'bodyweight', 10, 20, 1],
  ['10000000-0000-4000-8000-000000000127', 'Ab Wheel Rollout', 'anti_extension', 'abs', '["serratus_anterior","lats"]', 'bodyweight', 8, 15, 1],
  ['10000000-0000-4000-8000-000000000128', 'Lying Leg Raise', 'hip_flexion', 'abs', '["hip_flexors"]', 'bodyweight', 10, 20, 1],
  ['10000000-0000-4000-8000-000000000129', 'Kettlebell Swing', 'hip_hinge', 'glutes', '["hamstrings","lower_back"]', 'kettlebell', 10, 20, 2],
  ['10000000-0000-4000-8000-000000000130', 'Kettlebell Goblet Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'kettlebell', 8, 15, 2],
  ['10000000-0000-4000-8000-000000000131', 'Nordic Hamstring Curl', 'knee_flexion', 'hamstrings', '[]', 'bodyweight', 5, 10, 1],
  ['10000000-0000-4000-8000-000000000132', 'Belt Squat', 'knee_dominant', 'quads', '["glutes","adductors"]', 'machine', 8, 12, 5],
] as const;

export const DEFAULT_EXERCISES = [...CORE_EXERCISES, ...ADDITIONAL_EXERCISES] as const;

export const STARTER_FOODS = [
  ['starter-chicken-breast', 'Chicken breast, cooked', null, 100, 'g', 165, 31, 0, 3.6, 0],
  ['starter-white-rice', 'White rice, cooked', null, 100, 'g', 130, 2.7, 28.2, 0.3, 0.4],
  ['starter-brown-rice', 'Brown rice, cooked', null, 100, 'g', 123, 2.7, 25.6, 1, 1.6],
  ['starter-egg', 'Whole egg', null, 1, 'large egg', 72, 6.3, 0.4, 4.8, 0],
  ['starter-banana', 'Banana', null, 1, 'medium', 105, 1.3, 27, 0.4, 3.1],
  ['starter-oats', 'Rolled oats, dry', null, 40, 'g', 152, 5.1, 27.1, 3.2, 4],
  ['starter-greek-yogurt', 'Greek yogurt, plain nonfat', null, 170, 'g', 100, 17, 6, 0.7, 0],
  ['starter-tofu', 'Firm tofu', null, 100, 'g', 144, 17.3, 2.8, 8.7, 2.3],
  ['starter-salmon', 'Salmon, cooked', null, 100, 'g', 206, 22.1, 0, 12.4, 0],
  ['starter-broccoli', 'Broccoli, cooked', null, 100, 'g', 35, 2.4, 7.2, 0.4, 3.3],
  ['starter-milk', 'Milk, 2%', null, 250, 'ml', 125, 8.3, 12, 5, 0],
  ['starter-peanut-butter', 'Peanut butter', null, 32, 'g', 188, 8, 6.9, 16, 1.9],
] as const;

// Public-domain USDA FoodData Central records selected to make common Asian
// ingredients and dishes available before the first network search. Portions
// remain editable, and the original FDC id is retained for attribution.
export const REGIONAL_STARTER_FOODS = [
  ['usda-2708356', 'Rice noodles, cooked', 100, 'g', 107, 1.78, 23.87, 0.2, 1, '2708356'],
  ['usda-172467', 'Tempeh, cooked', 100, 'g', 195, 19.9, 7.62, 11.4, null, '172467'],
  ['usda-2707436', 'Edamame, cooked', 100, 'g', 140, 11.54, 8.63, 7.58, 5, '2707436'],
  ['usda-2706438', 'Chicken curry with rice', 100, 'g', 116, 4.96, 15.12, 4, 1, '2706438'],
  ['usda-2708418', 'Congee', 100, 'g', 39, 0.8, 8.4, 0.08, 0.1, '2708418'],
  ['usda-2708984', 'Congee, with egg', 100, 'g', 60, 3.12, 6.91, 2.06, 0.1, '2708984'],
] as const;

export async function migrateDatabase(db: SQLiteDatabase): Promise<void> {
  const journalMode = resolveDatabaseJournalMode(db);
  await db.execAsync(`PRAGMA foreign_keys = ON; PRAGMA journal_mode = ${journalMode};`);
  const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');

  const currentVersion = version?.user_version ?? 0;

  if (currentVersion < 1) {
    await db.execAsync(`
    CREATE TABLE IF NOT EXISTS exercises (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      name TEXT NOT NULL,
      movement_pattern TEXT NOT NULL,
      primary_muscle_group TEXT NOT NULL,
      secondary_muscle_groups TEXT NOT NULL DEFAULT '[]',
      equipment TEXT,
      target_rep_min INTEGER NOT NULL DEFAULT 8,
      target_rep_max INTEGER NOT NULL DEFAULT 12,
      load_increment REAL NOT NULL DEFAULT 2.5,
      notes TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS workouts (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      performed_on TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS workout_sets (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      workout_id TEXT NOT NULL REFERENCES workouts(id),
      exercise_id TEXT NOT NULL REFERENCES exercises(id),
      sort_order INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'working',
      reps INTEGER NOT NULL,
      load_value REAL NOT NULL,
      load_unit TEXT NOT NULL DEFAULT 'kg',
      rpe REAL,
      primary_muscle_group TEXT,
      secondary_muscle_groups TEXT,
      completed_at TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS meals (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      name TEXT NOT NULL,
      type TEXT,
      eaten_on TEXT NOT NULL,
      eaten_at TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS food_items (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      meal_id TEXT NOT NULL REFERENCES meals(id),
      sort_order INTEGER NOT NULL,
      name TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      calories_kcal REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbohydrate_g REAL NOT NULL,
      fat_g REAL NOT NULL,
      fibre_g REAL,
      source TEXT NOT NULL DEFAULT 'manual',
      confidence REAL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      name TEXT NOT NULL,
      servings REAL NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS recipe_ingredients (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      recipe_id TEXT NOT NULL REFERENCES recipes(id),
      sort_order INTEGER NOT NULL,
      name TEXT NOT NULL,
      quantity REAL NOT NULL,
      serving_quantity REAL NOT NULL,
      serving_unit TEXT NOT NULL,
      calories_kcal REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbohydrate_g REAL NOT NULL,
      fat_g REAL NOT NULL,
      fibre_g REAL,
      source TEXT NOT NULL,
      source_ref TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS nutrition_targets (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      calories_kcal REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbohydrate_g REAL NOT NULL,
      fat_g REAL NOT NULL,
      fibre_g REAL,
      desired_weekly_weight_change_percent REAL NOT NULL DEFAULT 0,
      weekly_check_in_day INTEGER,
      source TEXT NOT NULL DEFAULT 'manual',
      rationale TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT,
      type TEXT NOT NULL UNIQUE,
      enabled INTEGER NOT NULL DEFAULT 0,
      quiet_hours_start TEXT,
      quiet_hours_end TEXT,
      timezone TEXT NOT NULL,
      minimum_interval_minutes INTEGER NOT NULL DEFAULT 720,
      last_notified_at TEXT,
      conditions TEXT NOT NULL DEFAULT '{}',
      scheduled_notification_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY NOT NULL,
      table_name TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL DEFAULT 'upsert',
      payload_json TEXT NOT NULL,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TEXT,
      created_at TEXT NOT NULL,
      last_error TEXT,
      UNIQUE(table_name, entity_id)
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS workouts_timeline_idx ON workouts(performed_on DESC, started_at DESC);
    CREATE INDEX IF NOT EXISTS workout_sets_workout_idx ON workout_sets(workout_id, sort_order);
    CREATE INDEX IF NOT EXISTS workout_sets_exercise_idx ON workout_sets(exercise_id, completed_at DESC);
    CREATE INDEX IF NOT EXISTS meals_timeline_idx ON meals(eaten_on DESC, eaten_at DESC);
    CREATE INDEX IF NOT EXISTS food_items_meal_idx ON food_items(meal_id, sort_order);
    CREATE INDEX IF NOT EXISTS recipe_ingredients_recipe_idx ON recipe_ingredients(recipe_id, sort_order);
    CREATE INDEX IF NOT EXISTS sync_queue_retry_idx ON sync_queue(next_attempt_at, created_at);
    `);

    const now = new Date().toISOString();
    await withExclusiveTransaction(db, async (db) => {
      for (const exercise of DEFAULT_EXERCISES) {
        await db.runAsync(
          `INSERT OR IGNORE INTO exercises (
            id, name, movement_pattern, primary_muscle_group, secondary_muscle_groups,
            equipment, target_rep_min, target_rep_max, load_increment,
            created_at, updated_at, client_updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [...exercise, now, now, now],
        );
      }
      await db.execAsync('PRAGMA user_version = 1;');
    });
  }

  if (currentVersion < 2) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS user_profile (
        id TEXT PRIMARY KEY NOT NULL CHECK (id = 'current'),
        training_experience TEXT NOT NULL,
        available_equipment TEXT NOT NULL DEFAULT '[]',
        injury_flags TEXT NOT NULL DEFAULT '[]',
        goals TEXT NOT NULL DEFAULT '[]',
        typical_diet_pattern TEXT NOT NULL,
        preferred_load_unit TEXT NOT NULL DEFAULT 'kg',
        ai_data_consent INTEGER NOT NULL DEFAULT 0,
        ai_data_consented_at TEXT,
        onboarding_completed_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        client_updated_at TEXT NOT NULL
      );
      PRAGMA user_version = 2;
    `);
  }

  if (currentVersion < 3) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS wellness_logs (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT,
        kind TEXT NOT NULL,
        logged_on TEXT NOT NULL,
        logged_at TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'manual',
        mood_score INTEGER,
        energy_score INTEGER,
        stress_score INTEGER,
        soreness_score INTEGER,
        motivation_score INTEGER,
        sleep_duration_minutes INTEGER,
        sleep_quality_score INTEGER,
        body_weight_kg REAL,
        injury_flags TEXT NOT NULL DEFAULT '[]',
        notes TEXT,
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        client_updated_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE INDEX IF NOT EXISTS wellness_logs_timeline_idx ON wellness_logs(kind, logged_at DESC);
      PRAGMA user_version = 3;
    `);
  }

  if (currentVersion < 4) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS food_catalog_cache (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        brand TEXT,
        serving_quantity REAL NOT NULL,
        serving_unit TEXT NOT NULL,
        calories_kcal REAL NOT NULL,
        protein_g REAL NOT NULL,
        carbohydrate_g REAL NOT NULL,
        fat_g REAL NOT NULL,
        fibre_g REAL,
        source TEXT NOT NULL,
        source_ref TEXT,
        barcode TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        last_used_at TEXT
      );
      CREATE INDEX IF NOT EXISTS food_catalog_name_idx ON food_catalog_cache(name);
      CREATE UNIQUE INDEX IF NOT EXISTS food_catalog_source_ref_idx ON food_catalog_cache(source, source_ref) WHERE source_ref IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS food_catalog_barcode_idx ON food_catalog_cache(barcode) WHERE barcode IS NOT NULL;
    `);
    const foodNow = new Date().toISOString();
    await withExclusiveTransaction(db, async (db) => {
      for (const food of STARTER_FOODS) {
        await db.runAsync(
          `INSERT OR IGNORE INTO food_catalog_cache (
            id, name, brand, serving_quantity, serving_unit, calories_kcal,
            protein_g, carbohydrate_g, fat_g, fibre_g, source, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'starter', ?)`,
          [...food, foodNow],
        );
      }
      await db.execAsync('PRAGMA user_version = 4;');
    });
  }

  if (currentVersion < 5) {
    // A browser can be closed between individual schema statements. Inspect the
    // table before ALTER so an interrupted v5 upgrade remains safe to retry.
    await addColumnIfMissing(
      db,
      'user_profile',
      'medical_disclaimer_acknowledged_at',
      'TEXT',
    );
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS ai_conversations (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT,
        purpose TEXT NOT NULL DEFAULT 'wellness',
        title TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        last_message_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        client_updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE TABLE IF NOT EXISTS ai_messages (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT,
        conversation_id TEXT NOT NULL REFERENCES ai_conversations(id),
        sequence INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        structured_content TEXT NOT NULL DEFAULT '{}',
        metadata TEXT NOT NULL DEFAULT '{}',
        model TEXT,
        provider_message_id TEXT,
        local_status TEXT NOT NULL DEFAULT 'complete',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        client_updated_at TEXT NOT NULL,
        deleted_at TEXT,
        UNIQUE(conversation_id, sequence)
      );

      CREATE INDEX IF NOT EXISTS ai_conversations_recent_idx
        ON ai_conversations(status, last_message_at DESC);
      CREATE INDEX IF NOT EXISTS ai_messages_conversation_idx
        ON ai_messages(conversation_id, sequence);
      PRAGMA user_version = 5;
    `);
  }

  if (currentVersion < 6) {
    const exerciseNow = new Date().toISOString();
    await withExclusiveTransaction(db, async (db) => {
      for (const exercise of DEFAULT_EXERCISES) {
        await db.runAsync(
          `INSERT OR IGNORE INTO exercises (
            id, name, movement_pattern, primary_muscle_group, secondary_muscle_groups,
            equipment, target_rep_min, target_rep_max, load_increment,
            created_at, updated_at, client_updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [...exercise, exerciseNow, exerciseNow, exerciseNow],
        );
      }
      await db.execAsync('PRAGMA user_version = 6;');
    });
  }

  if (currentVersion < 7) {
    await addColumnIfMissing(db, 'meals', 'is_user_edited', 'INTEGER NOT NULL DEFAULT 0');
    await addColumnIfMissing(db, 'food_items', 'original_source', 'TEXT');
    await addColumnIfMissing(db, 'food_items', 'original_confidence', 'REAL');
    await addColumnIfMissing(db, 'food_items', 'is_user_edited', 'INTEGER NOT NULL DEFAULT 0');
    await withExclusiveTransaction(db, async (db) => {
      await db.runAsync(`UPDATE food_items
        SET original_source = COALESCE(original_source, source),
            original_confidence = COALESCE(original_confidence, confidence)
        WHERE original_source IS NULL OR (original_confidence IS NULL AND confidence IS NOT NULL)`);
      await db.execAsync('PRAGMA user_version = 7;');
    });
  }

  if (currentVersion < 8) {
    await addColumnIfMissing(db, 'sync_queue', 'failure_kind', 'TEXT');
    await addColumnIfMissing(db, 'sync_queue', 'failure_code', 'TEXT');
    await addColumnIfMissing(db, 'sync_queue', 'retry_paused', 'INTEGER NOT NULL DEFAULT 0');
    await db.runAsync(
      `UPDATE sync_queue
       SET failure_kind = COALESCE(failure_kind, 'transient'),
           failure_code = COALESCE(failure_code, 'LEGACY_RETRY'),
           last_error = 'A previous cloud sync attempt is waiting to retry.'
       WHERE attempt_count > 0`,
    );
    await db.execAsync(`
      CREATE INDEX IF NOT EXISTS sync_queue_pause_retry_idx
        ON sync_queue(retry_paused, next_attempt_at, created_at);
      PRAGMA user_version = 8;
    `);
  }

  if (currentVersion < 9) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS meal_photo_jobs (
        id TEXT PRIMARY KEY NOT NULL,
        image_base64 TEXT NOT NULL,
        media_type TEXT NOT NULL,
        source_label TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
        attempt_count INTEGER NOT NULL DEFAULT 0,
        retryable INTEGER NOT NULL DEFAULT 1,
        next_attempt_at TEXT,
        error_code TEXT,
        error_message TEXT,
        request_id TEXT,
        result_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS meal_photo_jobs_status_idx
        ON meal_photo_jobs(status, retryable, next_attempt_at, created_at);
      PRAGMA user_version = 9;
    `);
  }

  if (currentVersion < 10) {
    await addColumnIfMissing(db, 'workouts', 'scheduled_at', 'TEXT');
    await addColumnIfMissing(db, 'workouts', 'plan_json', 'TEXT');
    await db.execAsync(`
      CREATE INDEX IF NOT EXISTS workouts_upcoming_plan_idx
        ON workouts(status, scheduled_at)
        WHERE status = 'planned' AND deleted_at IS NULL;
      PRAGMA user_version = 10;
    `);
  }

  if (currentVersion < 11) {
    await addColumnIfMissing(
      db,
      'nutrition_targets',
      'desired_weekly_weight_change_percent',
      'REAL NOT NULL DEFAULT 0',
    );
    await db.execAsync('PRAGMA user_version = 11;');
  }

  if (currentVersion < 12) {
    const exerciseNow = new Date().toISOString();
    await withExclusiveTransaction(db, async (db) => {
      for (const exercise of DEFAULT_EXERCISES) {
        await db.runAsync(
          `INSERT OR IGNORE INTO exercises (
            id, name, movement_pattern, primary_muscle_group, secondary_muscle_groups,
            equipment, target_rep_min, target_rep_max, load_increment,
            created_at, updated_at, client_updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [...exercise, exerciseNow, exerciseNow, exerciseNow],
        );
      }
      await db.runAsync(`UPDATE exercises SET secondary_muscle_groups = '["lats","biceps","middle_traps","rhomboids"]', updated_at = ?, client_updated_at = ? WHERE id = '10000000-0000-4000-8000-000000000003'`, [exerciseNow, exerciseNow]);
      await db.runAsync(`UPDATE exercises SET secondary_muscle_groups = '["upper_back","middle_traps","rhomboids"]', updated_at = ?, client_updated_at = ? WHERE id IN ('10000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000025')`, [exerciseNow, exerciseNow]);
      await db.runAsync(`UPDATE exercises SET secondary_muscle_groups = '["middle_traps","lower_traps","rotator_cuff"]', updated_at = ?, client_updated_at = ? WHERE id = '10000000-0000-4000-8000-000000000026'`, [exerciseNow, exerciseNow]);
      await db.runAsync(`UPDATE exercises SET primary_muscle_group = 'hip_abductors', secondary_muscle_groups = '["glutes"]', updated_at = ?, client_updated_at = ? WHERE id = '10000000-0000-4000-8000-000000000033'`, [exerciseNow, exerciseNow]);
      await db.runAsync(`UPDATE exercises SET primary_muscle_group = 'hip_flexors', secondary_muscle_groups = '["abs"]', updated_at = ?, client_updated_at = ? WHERE id = '10000000-0000-4000-8000-000000000041'`, [exerciseNow, exerciseNow]);
      await db.runAsync(`UPDATE exercises SET primary_muscle_group = 'brachialis', secondary_muscle_groups = '["biceps","forearms"]', updated_at = ?, client_updated_at = ? WHERE id = '10000000-0000-4000-8000-000000000037'`, [exerciseNow, exerciseNow]);
      await db.execAsync('PRAGMA user_version = 12;');
    });
  }

  if (currentVersion < 13) {
    const foodNow = new Date().toISOString();
    await withExclusiveTransaction(db, async (db) => {
      for (const food of REGIONAL_STARTER_FOODS) {
        await db.runAsync(
          `INSERT OR IGNORE INTO food_catalog_cache (
            id, name, serving_quantity, serving_unit, calories_kcal,
            protein_g, carbohydrate_g, fat_g, fibre_g, source, source_ref, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'usda_fdc', ?, ?)`,
          [...food, foodNow],
        );
      }
      await db.execAsync('PRAGMA user_version = 13;');
    });
  }

  if (currentVersion < 14) {
    const exerciseNow = new Date().toISOString();
    await addColumnIfMissing(db, 'workout_sets', 'primary_muscle_group', 'TEXT');
    await addColumnIfMissing(db, 'workout_sets', 'secondary_muscle_groups', 'TEXT');
    await withExclusiveTransaction(db, async (db) => {
      await db.runAsync(`UPDATE workout_sets
        SET primary_muscle_group = COALESCE(primary_muscle_group, (
              SELECT primary_muscle_group FROM exercises WHERE exercises.id = workout_sets.exercise_id
            )),
            secondary_muscle_groups = COALESCE(secondary_muscle_groups, (
              SELECT secondary_muscle_groups FROM exercises WHERE exercises.id = workout_sets.exercise_id
            ))
        WHERE primary_muscle_group IS NULL OR secondary_muscle_groups IS NULL`);
      const pendingSetRows = await db.getAllAsync<{
        queue_id: string;
        payload_json: string;
        primary_muscle_group: string | null;
        secondary_muscle_groups: string | null;
      }>(`SELECT queue.id AS queue_id, queue.payload_json,
          workout_sets.primary_muscle_group, workout_sets.secondary_muscle_groups
        FROM sync_queue AS queue
        JOIN workout_sets ON workout_sets.id = queue.entity_id
        WHERE queue.table_name = 'sets'`);
      for (const row of pendingSetRows) {
        try {
          const payload = JSON.parse(row.payload_json) as Record<string, unknown>;
          payload.primary_muscle_group = row.primary_muscle_group;
          payload.secondary_muscle_groups = row.secondary_muscle_groups
            ? JSON.parse(row.secondary_muscle_groups) as string[]
            : [];
          await db.runAsync('UPDATE sync_queue SET payload_json = ? WHERE id = ?', [JSON.stringify(payload), row.queue_id]);
        } catch {
          // Leave malformed legacy queue entries available for the existing sync inspector.
        }
      }
      const revisions = [
        ['10000000-0000-4000-8000-000000000003', 'upper_back', '["lats","biceps","rear_delts"]'],
        ['10000000-0000-4000-8000-000000000004', 'front_delts', '["triceps","side_delts"]'],
        ['10000000-0000-4000-8000-000000000006', 'rear_delts', '["middle_traps","rhomboids"]'],
        ['10000000-0000-4000-8000-000000000007', 'quads', '["glutes","adductors"]'],
        ['10000000-0000-4000-8000-000000000010', 'abs', '[]'],
        ['10000000-0000-4000-8000-000000000020', 'upper_back', '["lats","biceps","rear_delts"]'],
        ['10000000-0000-4000-8000-000000000025', 'rear_delts', '["middle_traps","rhomboids"]'],
        ['10000000-0000-4000-8000-000000000029', 'quads', '["glutes","adductors"]'],
        ['10000000-0000-4000-8000-000000000030', 'quads', '["glutes","adductors"]'],
        ['10000000-0000-4000-8000-000000000040', 'abs', '[]'],
        ['10000000-0000-4000-8000-000000000045', 'quads', '["glutes","adductors"]'],
        ['10000000-0000-4000-8000-000000000047', 'chest', '["triceps","front_delts","serratus_anterior"]'],
        ['10000000-0000-4000-8000-000000000050', 'obliques', '["abs"]'],
        ['10000000-0000-4000-8000-000000000055', 'serratus_anterior', '[]'],
      ] as const;
      for (const [id, primary, secondary] of revisions) {
        await db.runAsync(
          `UPDATE exercises SET primary_muscle_group = ?, secondary_muscle_groups = ?,
            updated_at = ?, client_updated_at = ? WHERE id = ?`,
          [primary, secondary, exerciseNow, exerciseNow, id],
        );
      }
      await db.execAsync('PRAGMA user_version = 14;');
    });
  }

  if (currentVersion < 15) {
    const exerciseNow = new Date().toISOString();
    await withExclusiveTransaction(db, async (db) => {
      for (const exercise of ADDITIONAL_EXERCISES) {
        await db.runAsync(
          `INSERT OR IGNORE INTO exercises (
            id, name, movement_pattern, primary_muscle_group, secondary_muscle_groups,
            equipment, target_rep_min, target_rep_max, load_increment,
            created_at, updated_at, client_updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [...exercise, exerciseNow, exerciseNow, exerciseNow],
        );
      }
      await db.execAsync('PRAGMA user_version = 15;');
    });
  }
  if (currentVersion < 16) {
    await withExclusiveTransaction(db, async (db) => {
      await addColumnIfMissing(db, 'user_profile', 'training_programme', 'TEXT');
      await db.execAsync('PRAGMA user_version = 16;');
    });
  }
  if (currentVersion < 17) {
    await withExclusiveTransaction(db, async (db) => {
      await migratePrivateFoods(db);
      await db.execAsync('PRAGMA user_version = 17;');
    });
  }
  if (currentVersion < 18) {
    await withExclusiveTransaction(db, async (db) => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS nutrition_day_states (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT,
          logged_on TEXT NOT NULL UNIQUE,
          state TEXT NOT NULL DEFAULT 'partial'
            CHECK (state IN ('partial', 'complete')),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          client_updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        CREATE INDEX IF NOT EXISTS nutrition_day_states_date_idx
          ON nutrition_day_states(logged_on DESC)
          WHERE deleted_at IS NULL;
        CREATE INDEX IF NOT EXISTS nutrition_day_states_sync_idx
          ON nutrition_day_states(client_updated_at, id);
      `);
      await db.execAsync('PRAGMA user_version = 18;');
    });
  }
  if (currentVersion < 19) {
    await withExclusiveTransaction(db, async (db) => {
      await addColumnIfMissing(db, 'nutrition_targets', 'weekly_check_in_day', 'INTEGER');
      await db.execAsync('PRAGMA user_version = 19;');
    });
  }
  if (currentVersion < 21) {
    await withExclusiveTransaction(db, async (db) => {
      await addColumnIfMissing(db, 'food_catalog_cache', 'metadata_json', "TEXT NOT NULL DEFAULT '{}'");
      await db.execAsync('PRAGMA user_version = 21;');
    });
  }
  if (currentVersion < 22) {
    await withExclusiveTransaction(db, async (db) => {
      await addColumnIfMissing(db, 'workout_sets', 'group_id', 'TEXT');
      await db.execAsync('CREATE INDEX IF NOT EXISTS workout_sets_group_idx ON workout_sets(workout_id, group_id, sort_order);');
      await db.execAsync('PRAGMA user_version = 22;');
    });
  }

  // Recipes (issue 14), after supersets (22).
  if (currentVersion < 23) {
    await withExclusiveTransaction(db, async (db) => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS recipes (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT,
          name TEXT NOT NULL,
          servings REAL NOT NULL CHECK (servings > 0),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          client_updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        CREATE TABLE IF NOT EXISTS recipe_ingredients (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT,
          recipe_id TEXT NOT NULL REFERENCES recipes(id),
          sort_order INTEGER NOT NULL,
          name TEXT NOT NULL,
          quantity REAL NOT NULL CHECK (quantity > 0),
          serving_quantity REAL NOT NULL CHECK (serving_quantity > 0),
          serving_unit TEXT NOT NULL,
          calories_kcal REAL NOT NULL,
          protein_g REAL NOT NULL,
          carbohydrate_g REAL NOT NULL,
          fat_g REAL NOT NULL,
          fibre_g REAL,
          source TEXT NOT NULL,
          source_ref TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          client_updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        CREATE INDEX IF NOT EXISTS recipes_sync_idx ON recipes(client_updated_at, id);
        CREATE INDEX IF NOT EXISTS recipe_ingredients_recipe_idx
          ON recipe_ingredients(recipe_id, sort_order);
      `);
      await db.execAsync('PRAGMA user_version = 23;');
    });
  }
  await seedMissingSingaporeFoods(db);
}

// Catalogue releases are independent of schema versions. Existing devices need
// additions too; never replace a cached row or a user's logged nutrition snapshot.
async function seedMissingSingaporeFoods(db: SQLiteDatabase): Promise<void> {
  const rows = await db.getAllAsync<{ id: string }>(
    "SELECT id FROM food_catalog_cache WHERE source = 'sg_estimate'",
  );
  const existing = new Set(rows.map((row) => row.id));
  const missing = SINGAPORE_FOOD_ESTIMATES.filter((food) => !existing.has(food.id));
  if (!missing.length) return;
  await withExclusiveTransaction(db, async (transactionDb) => {
    const now = new Date().toISOString();
    for (const food of missing) {
      await transactionDb.runAsync(
        `INSERT OR IGNORE INTO food_catalog_cache (
          id, name, brand, serving_quantity, serving_unit, calories_kcal,
          protein_g, carbohydrate_g, fat_g, fibre_g, source, source_ref,
          metadata_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sg_estimate', ?, ?, ?)`,
        [food.id, food.name, food.brand, food.servingQuantity, food.servingUnit,
          food.caloriesKcal, food.proteinG, food.carbohydrateG, food.fatG,
          food.fibreG, food.sourceRef, JSON.stringify({
            method: 'recipe-derived estimate',
            source: 'USDA FoodData Central (CC0 1.0)',
            ingredients: food.ingredients,
          }), now],
      );
    }
  });
}
