import { expect, test } from 'vitest';
import { getTrainer, setTrainer, subscribe } from './devices';

test('registry notifies subscribers', () => {
  let n = 0;
  const off = subscribe(() => n++);
  setTrainer(null);
  off();
  setTrainer(null);
  expect(n).toBe(1);
  expect(getTrainer()).toBeNull();
});
