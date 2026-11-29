import { useEffect } from 'react';
import { installLifecycle } from '../recording/session';
import { ConnPill } from './ConnPill';
import { DevicesScreen } from './DevicesScreen';
import { RecoveryDialog } from './RecoveryDialog';
import { RideScreen } from './RideScreen';
import { RidesScreen } from './RidesScreen';
import { SettingsScreen } from './SettingsScreen';
import { StressScreen } from './StressScreen';
import { SummaryScreen } from './SummaryScreen';
import { useHashRoute, type RouteName } from './useHashRoute';

const NAV: [RouteName, string, string][] = [
  ['ride', '#/ride', 'Ride'],
  ['rides', '#/rides', 'Rides'],
  ['devices', '#/devices', 'Devices'],
  ['settings', '#/settings', 'Settings'],
];

export function App() {
  const route = useHashRoute();
  useEffect(installLifecycle, []);
  return (
    <div className="app">
      <header className="topbar">
        <h1>Zwoft</h1>
        <nav>
          {NAV.map(([name, href, label]) => (
            <a
              key={name}
              href={href}
              className={
                route.name === name || (name === 'rides' && route.name === 'summary')
                  ? 'active'
                  : ''
              }
            >
              {label}
            </a>
          ))}
        </nav>
        <ConnPill label="Trainer" source="trainer" />
        <ConnPill label="HR" source="hrm" />
      </header>
      <main>
        {route.name === 'ride' && <RideScreen />}
        {route.name === 'rides' && <RidesScreen />}
        {route.name === 'summary' && <SummaryScreen id={route.id!} key={route.id} />}
        {route.name === 'devices' && <DevicesScreen />}
        {route.name === 'settings' && <SettingsScreen />}
        {route.name === 'stress' && <StressScreen />}
      </main>
      <RecoveryDialog />
    </div>
  );
}
