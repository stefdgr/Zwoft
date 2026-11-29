// Serialises GATT operations on one device: Chrome rejects overlapping operations
// with "GATT operation already in progress".

export class GattTimeoutError extends Error {
  constructor(ms: number) {
    super(`GATT operation timed out after ${ms} ms`);
    this.name = 'GattTimeoutError';
  }
}

export function withTimeout<T>(p: Promise<T>, ms: number, err: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(err()), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

export class GattQueue {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly timeoutMs = 5000) {}

  run<T>(op: () => Promise<T>): Promise<T> {
    const result = this.tail.then(() =>
      withTimeout(op(), this.timeoutMs, () => new GattTimeoutError(this.timeoutMs)),
    );
    // Keep the chain alive regardless of this op's outcome.
    this.tail = result.catch(() => undefined);
    return result;
  }
}
