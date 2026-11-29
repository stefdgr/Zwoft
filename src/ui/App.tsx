import { useEffect, useReducer, useState } from 'react';
import { getTrainer } from '../core/devices';
import { handleStravaCallback, loadAuthState, startUploader } from '../strava';
import { installLifecycle, session } from '../recording/session';
import './install';
import { ConnPill } from './ConnPill';
import { DevicesScreen } from './DevicesScreen';
import { RecoveryDialog } from './RecoveryDialog';
import { RideScreen } from './RideScreen';
import { RidesScreen } from './RidesScreen';
import { SettingsScreen } from './SettingsScreen';
import { BuilderScreen } from './BuilderScreen';
import { StressScreen } from './StressScreen';
import { SummaryScreen } from './SummaryScreen';
import { WorkoutsScreen } from './WorkoutsScreen';
import { useHashRoute, type RouteName } from './useHashRoute';

const NAV: [RouteName, string, string][] = [
  ['ride', '#/ride', 'Ride'],
  ['workouts', '#/workouts', 'Workouts'],
  ['rides', '#/rides', 'Rides'],
  ['devices', '#/devices', 'Devices'],
  ['settings', '#/settings', 'Settings'],
];

if (import.meta.env.DEV) {
  // Test hook for the Playwright check (dev server only).
  (window as unknown as { __zwoft: unknown }).__zwoft = { getTrainer, session };
}

export function App() {
  const route = useHashRoute();
  const [, force] = useReducer((n: number) => n + 1, 0);
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => session.subscribe((e) => e === 'state' && force()), []);
  useEffect(() => setNavOpen(false), [route.name]);
  // Focus mode: while a ride is running the top bar collapses to dots + "⋯".
  const riding = session.state === 'running';
  const slim = riding && route.name === 'ride' && !navOpen;
  useEffect(installLifecycle, []);
  useEffect(() => {
    void handleStravaCallback()
      .then(() => loadAuthState())
      .then(() => startUploader())
      .catch(() => undefined);
  }, []);
  return (
    <div className={`app ${route.name === 'ride' ? 'fit' : ''}`}>
      <header className={`topbar ${slim ? 'slim' : ''}`}>
        <h1>Zwoft</h1>
        <nav hidden={slim}>
          {NAV.map(([name, href, label]) => (
            <a
              key={name}
              href={href}
              className={
                route.name === name ||
                (name === 'rides' && route.name === 'summary') ||
                (name === 'workouts' && route.name === 'builder')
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
        {riding && route.name === 'ride' && (
          <button
            className="more-btn"
            aria-label="Menu"
            aria-expanded={navOpen}
            data-testid="nav-more"
            onClick={() => setNavOpen((o) => !o)}
          >
            ⋯
          </button>
        )}
      </header>
      <main>
        {route.name === 'ride' && <RideScreen workoutId={route.params?.workout} />}
        {route.name === 'workouts' && <WorkoutsScreen />}
        {route.name === 'builder' && <BuilderScreen id={route.id} key={route.id ?? 'new'} />}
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
