import { describe, expect, it } from 'vitest';
import { GattQueue, GattTimeoutError } from './gattQueue';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('GattQueue', () => {
  it('runs operations one at a time, in order', async () => {
    const q = new GattQueue();
    let running = 0;
    let maxRunning = 0;
    const order: number[] = [];
    const op = (i: number) => async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await delay(5);
      order.push(i);
      running--;
      return i;
    };
    const results = await Promise.all([q.run(op(1)), q.run(op(2)), q.run(op(3))]);
    expect(results).toEqual([1, 2, 3]);
    expect(order).toEqual([1, 2, 3]);
    expect(maxRunning).toBe(1);
  });

  it('a failing op does not break the chain', async () => {
    const q = new GattQueue();
    const a = q.run(() => Promise.reject(new Error('boom')));
    const b = q.run(() => Promise.resolve('ok'));
    await expect(a).rejects.toThrow('boom');
    await expect(b).resolves.toBe('ok');
  });

  it('times out hung ops and continues', async () => {
    const q = new GattQueue(20);
    const a = q.run(() => new Promise(() => undefined));
    const b = q.run(() => Promise.resolve(1));
    await expect(a).rejects.toBeInstanceOf(GattTimeoutError);
    await expect(b).resolves.toBe(1);
  });
});
