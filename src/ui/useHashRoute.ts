import { useEffect, useState } from 'react';

export type RouteName = 'ride' | 'rides' | 'summary' | 'devices' | 'settings' | 'stress';
export interface Route {
  name: RouteName;
  id?: string;
}

export function parse(hash = window.location.hash): Route {
  const m = /^#\/([a-z]+)(?:\/(.+))?$/.exec(hash);
  switch (m?.[1]) {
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
