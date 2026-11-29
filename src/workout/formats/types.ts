import type { Workout } from '../model';

export interface ParseResult {
  workout: Workout;
  warnings: string[];
}
