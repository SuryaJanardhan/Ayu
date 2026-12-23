export interface MealPlateItem {
  name: string;
  quantity: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface MealCacheItem {
  ai_model?: string;
  normalized_phrase: string;
  display_name: string;
  quantity?: string;
  items?: MealPlateItem[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  hit_count: number;
  created_at: string;
  last_used_at: string;
  image_url?: string;
}

export interface MealLog {
  ai_model?: string;
  id?: number;
  date: string; // YYYY-MM-DD
  meal_type: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  raw_phrase: string;
  display_name: string;
  quantity?: string;
  items?: MealPlateItem[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  logged_at: string;
  was_cached?: boolean;
  image_url?: string;
}

export type PendingMealSyncStatus =
  | 'queued'
  | 'processing'
  | 'pending_offline'
  | 'failed_ai'
  | 'failed_parse';

export interface PendingMealSync {
  id?: number;
  date: string; // YYYY-MM-DD
  meal_type: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  mode: 'photo' | 'label' | 'text';
  raw_phrase: string;
  image_url?: string;
  status: PendingMealSyncStatus;
  error_message?: string;
  retry_count?: number;
  next_retry_at?: string;
  created_at: string;
  last_attempt_at?: string;
}

export interface NotificationRule {
  id: string;
  emoji: string;
  title: string;
  body: string;
  hour: number; // 0-23
  minute: number; // 0-59
  enabled: boolean;
  isCustom?: boolean;
}

export interface ExerciseSet {
  set_number: number;
  weight_kg: number;
  reps: number;
  rpe?: number;
}

export interface WorkoutExercise {
  name: string;
  target_sets: number;
  sets: ExerciseSet[];
}

export interface WorkoutTemplate {
  id: string;
  name: string;
  category: 'strength' | 'cardio' | 'mobility';
  exercises: {
    name: string;
    target_sets: number;
    default_reps: number;
    default_weight_kg: number;
  }[];
}

export interface WorkoutSession {
  id?: number;
  template_id?: string;
  name: string;
  date: string; // YYYY-MM-DD
  started_at: string;
  completed_at: string;
  duration_minutes: number;
  rpe: number;
  notes?: string;
  exercises: {
    name: string;
    sets: ExerciseSet[];
  }[];
}

export interface DailyTargets {
  date: string; // YYYY-MM-DD
  target_calories: number;
  target_protein_g: number;
  target_carbs_g: number;
  target_fat_g: number;
  target_water_ml: number;
  is_override: boolean;
}

export interface DailyBiometrics {
  date: string; // YYYY-MM-DD
  weight_kg?: number;
  weight_is_manual: boolean;
  sleep_hours?: number;
  sleep_is_manual: boolean;
  steps?: number;
  steps_is_manual?: boolean;
  resting_hr?: number;
  water_ml: number;
  updated_at: string;
}

export interface ProgressPhoto {
  id?: number;
  date: string; // YYYY-MM-DD
  label: string;
  image_url: string; // compressed DataURL
  weight_kg?: number;
  created_at: string;
}

export interface WeeklySnapshot {
  id?: number;
  snapshot_date: string; // YYYY-MM-DD
  week_label: string;
  compressed_data: string; // gzipped base64
  original_bytes: number;
  compressed_bytes: number;
  ratio_percent: number;
  created_at: string;
}
