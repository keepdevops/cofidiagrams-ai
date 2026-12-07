// React view of the app-wide theme (lib/data/themeStore.js).

import { useSyncExternalStore } from 'react';
import { getTheme, subscribeTheme } from '../lib/data/themeStore.js';

export function useTheme() {
  return useSyncExternalStore(subscribeTheme, getTheme);
}
