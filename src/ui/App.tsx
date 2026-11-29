import { ConnPill } from './ConnPill';
import { DevicesScreen } from './DevicesScreen';
import { StressScreen } from './StressScreen';
import { useHashRoute } from './useHashRoute';

export function App() {
  const route = useHashRoute();
  return (
    <div className="app">
      <header className="topbar">
        <h1>Zwoft</h1>
        <nav>
          <a href="#/devices" className={route === 'devices' ? 'active' : ''}>
            Devices
          </a>
          <a href="#/stress" className={route === 'stress' ? 'active' : ''}>
            Stress
          </a>
        </nav>
        <ConnPill label="Trainer" source="trainer" />
        <ConnPill label="HR" source="hrm" />
      </header>
      <main>{route === 'stress' ? <StressScreen /> : <DevicesScreen />}</main>
    </div>
  );
}
