// Demo/preview build only (`vite build --mode demo`): connect the simulators so the app can be
// explored without Bluetooth hardware, and show a banner saying so.
import { setHrm, setTrainer } from './core/devices';
import { SimHrm } from './sim/simHrm';
import { SimTrainer } from './sim/simTrainer';

export async function startDemo(): Promise<void> {
  const banner = document.createElement('div');
  banner.textContent =
    'Demo preview — simulated trainer & heart rate (no Bluetooth, Strava disabled)';
  banner.style.cssText =
    'position:fixed;left:0;right:0;bottom:0;z-index:1000;padding:4px 8px;font:12px system-ui;' +
    'text-align:center;background:#3fa9f5;color:#0b0d10;pointer-events:none;opacity:.9';
  document.body.appendChild(banner);
  const trainer = new SimTrainer();
  const hrm = new SimHrm();
  setTrainer(trainer);
  setHrm(hrm);
  await Promise.all([trainer.connect(), hrm.connect()]);
}
