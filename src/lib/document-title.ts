const TITLES: Record<string, string> = {
  '/': 'Tonight',
  '/standings': 'Standings',
  '/players': 'Players',
  '/pots': 'Pots',
  '/special-events': 'Special Events',
  '/season': 'Season',
  '/settings': 'Settings',
  '/login': 'Sign in',
  '/tv': 'Projector',
}

/** Browser-tab title for a route. Screen readers announce this on navigation. */
export function documentTitle(pathname: string): string {
  const name = TITLES[pathname] ?? 'Scoreboard'
  return `${name} · Putts & Pints`
}
