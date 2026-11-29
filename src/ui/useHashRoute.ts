import { useEffect, useState } from 'react';

export type RouteName =
  'ride' | 'rides' | 'summary' | 'devices' | 'settings' | 'stress' | 'workouts' | 'builder';
export interface Route {
  name: RouteName;
  id?: string;
  /** Query parameters, e.g. `#/ride?workout=<id>`. */
  params?: Record<string, string>;
}

export function parse(hash = window.location.hash): Route {
  const [path = '', query = ''] = hash.split('?', 2);
  const params = Object.fromEntries(new URLSearchParams(query));
  const m = /^#\/([a-z]+)(?:\/(.+))?$/.exec(path);
  switch (m?.[1]) {
    case 'ride':
      return { name: 'ride', params };
    case 'builder':
      return { name: 'builder', id: m[2] ? decodeURIComponent(m[2]) : undefined };
    case 'workouts':
    case 'rides':
    case 'devices':
    case 'settings':
    case 'stress':
      return { name: m[1] };
    case 'summary':
      return m[2] ? { name: 'summary', id: decodeURIComponent(m[2]) } : { name: 'rides' };
    default:
      return { name: 'ride' };
  }
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parse());
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const go = (hash: string): void => {
  window.location.hash = hash;
};
