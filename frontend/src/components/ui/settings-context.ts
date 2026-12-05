import { createContext } from 'react';

// Sheets can open Settings without dismissing or remounting their own content.
export const SettingsContext = createContext<(() => void) | undefined>(undefined);
