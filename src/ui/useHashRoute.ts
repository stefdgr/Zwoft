import { useEffect, useState } from 'react';

export type Route = 'devices' | 'stress';

function parse(): Route {
  return window.location.hash === '#/stress' ? 'stress' : 'devices';
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
