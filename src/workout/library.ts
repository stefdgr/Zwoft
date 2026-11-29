import { deleteWorkout, getWorkout, listWorkouts, putWorkout } from '../recording/store';
import { BUILTIN_WORKOUTS } from './builtin';
import { importWorkoutFile } from './formats';
import { newWorkoutId, type Workout } from './model';

/** Built-in workouts followed by the user's (newest name order). */
export async function listAllWorkouts(): Promise<Workout[]> {
  const mine = await listWorkouts().catch(() => [] as Workout[]);
  mine.sort((a, b) => a.name.localeCompare(b.name));
  return [...BUILTIN_WORKOUTS, ...mine];
}

export async function getWorkoutById(id: string): Promise<Workout | undefined> {
  return BUILTIN_WORKOUTS.find((w) => w.id === id) ?? (await getWorkout(id));
}

/** Persist as a user workout (built-ins and imports get a fresh id when copied). */
export async function saveUserWorkout(w: Workout): Promise<Workout> {
  const saved: Workout = { ...w, source: 'user' };
  await putWorkout(saved);
  return saved;
}

export const removeUserWorkout = deleteWorkout;

/** A user-owned editable copy of any workout. */
export const copyWorkout = (w: Workout): Workout => ({
  ...structuredClone(w),
  id: newWorkoutId(),
  name: `${w.name} (copy)`,
  source: 'user',
});

/** Import files; imported workouts are saved as user workouts. */
export async function importFiles(
  files: File[],
): Promise<{ imported: Workout[]; warnings: string[] }> {
  const imported: Workout[] = [];
  const warnings: string[] = [];
  for (const f of files) {
    try {
      const res = await importWorkoutFile(f);
      imported.push(await saveUserWorkout(res.workout));
      warnings.push(...res.warnings.map((w) => `${f.name}: ${w}`));
    } catch (e) {
      warnings.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { imported, warnings };
}
