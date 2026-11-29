// Connect / auto-reconnect state machine shared by BLE devices.
import type { ConnState } from '../core/types';
import { withTimeout } from './gattQueue';

const DEFAULT_DELAYS_S = [1, 2, 4, 8, 15, 30];

export class ManagedConnection {
  private _state: ConnState = 'disconnected';
  private stopped = false;
  private reconnecting = false;
  private readonly listeners = new Set<(s: ConnState) => void>();

  constructor(
    private readonly device: BluetoothDevice,
    private readonly setup: (server: BluetoothRemoteGATTServer) => Promise<void>,
    private readonly delaysS: number[] = DEFAULT_DELAYS_S,
    private readonly connectTimeoutMs = 15000,
  ) {
    device.addEventListener('gattserverdisconnected', this.onDisconnected);
  }

  get state(): ConnState {
    return this._state;
  }

  onState(cb: (s: ConnState) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Initial connection. Throws if it fails (no automatic retry for the first attempt). */
  async start(): Promise<void> {
    this.stopped = false;
    this.set('connecting');
    try {
      await this.connectOnce();
      this.set('connected');
    } catch (e) {
      this.stopped = true;
      this.safeDisconnect();
      this.set('disconnected');
      throw e;
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.safeDisconnect();
    this.set('disconnected');
  }

  private async connectOnce(): Promise<void> {
    const gatt = this.device.gatt;
    if (!gatt) throw new Error('Device has no GATT server');
    const server = await withTimeout(
      gatt.connect(),
      this.connectTimeoutMs,
      () => new Error('Connect timed out'),
    );
    await this.setup(server);
    if (!gatt.connected) throw new Error('Disconnected during setup');
  }

  private readonly onDisconnected = () => {
    if (this.stopped) {
      this.set('disconnected');
      return;
    }
    if (this.reconnecting || this._state === 'connecting') return;
    void this.reconnectLoop();
  };

  private async reconnectLoop(): Promise<void> {
    this.reconnecting = true;
    this.set('reconnecting');
    let attempt = 0;
    while (!this.stopped) {
      const delay = this.delaysS[Math.min(attempt, this.delaysS.length - 1)] ?? 30;
      attempt++;
      await new Promise((r) => setTimeout(r, delay * 1000));
      if (this.stopped) break;
      try {
        await this.connectOnce();
        this.reconnecting = false;
        this.set('connected');
        return;
      } catch {
        this.safeDisconnect();
      }
    }
    this.reconnecting = false;
  }

  private safeDisconnect(): void {
    try {
      this.device.gatt?.disconnect();
    } catch {
      /* ignore */
    }
  }

  private set(s: ConnState): void {
    if (s === this._state) return;
    this._state = s;
    for (const cb of this.listeners) cb(s);
  }
}
