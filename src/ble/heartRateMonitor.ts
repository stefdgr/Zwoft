// Heart rate strap over the standard Heart Rate Service (0x180D).
import type { ConnState, HeartRateData, HeartRateSource } from '../core/types';
import { ManagedConnection } from './connection';
import { GattQueue } from './gattQueue';
import { parseHeartRate } from './parsers';
import * as U from './uuids';

export class HeartRateMonitor implements HeartRateSource {
  readonly kind = 'ble' as const;
  readonly name: string;
  private readonly conn: ManagedConnection;
  private readonly listeners = new Set<(d: HeartRateData) => void>();

  /** Opens the Chrome device chooser (must be called from a user gesture). */
  static async connect(): Promise<HeartRateMonitor> {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [U.HEART_RATE_SERVICE] }],
      optionalServices: [U.DEVICE_INFORMATION_SERVICE],
    });
    const h = new HeartRateMonitor(device);
    await h.start();
    return h;
  }

  constructor(
    device: BluetoothDevice,
    private readonly now: () => number = () => performance.now(),
    reconnectDelaysS?: number[],
  ) {
    this.name = device.name ?? 'Heart rate';
    this.conn = new ManagedConnection(device, (s) => this.setup(s), reconnectDelaysS);
  }

  start(): Promise<void> {
    return this.conn.start();
  }

  get state(): ConnState {
    return this.conn.state;
  }

  onState(cb: (s: ConnState) => void): () => void {
    return this.conn.onState(cb);
  }

  onData(cb: (d: HeartRateData) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  disconnect(): Promise<void> {
    return this.conn.stop();
  }

  private async setup(server: BluetoothRemoteGATTServer): Promise<void> {
    const q = new GattQueue();
    const svc = await q.run(() => server.getPrimaryService(U.HEART_RATE_SERVICE));
    const ch = await q.run(() => svc.getCharacteristic(U.HEART_RATE_MEASUREMENT));
    ch.addEventListener('characteristicvaluechanged', this.onMeasurement);
    await q.run(() => ch.startNotifications());
  }

  private readonly onMeasurement = (ev: Event) => {
    const v = (ev.target as BluetoothRemoteGATTCharacteristic).value;
    if (!v) return;
    const m = parseHeartRate(v);
    if (!m || m.hr === 0) return; // 0 = strap not in skin contact
    const d: HeartRateData = { t: this.now(), hr: m.hr };
    if (m.rr) d.rr = m.rr;
    for (const cb of this.listeners) cb(d);
  };
}
