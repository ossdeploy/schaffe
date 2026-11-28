import { createContext, useContext } from 'react';

export type ThemeMode = 'light' | 'dark';

export interface ThemeContextValue {
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  toggle: () => void;
}

export const ThemeContext = createContext<ThemeContextValue>({ mode: 'light', setMode: () => {}, toggle: () => {} });
export const useThemeMode = () => useContext(ThemeContext);

export const THEME_STORAGE_KEY = 'kollege.theme';

export function initialThemeMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    /* storage blocked */
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Neutral palette per mode, shared by antd tokens, CSS variables and charts. */
export const PALETTE = {
  light: {
    bgLayout: '#f6f7f9',
    bgContainer: '#ffffff',
    bgElevated: '#ffffff',
    bgSider: '#fbfbfc',
    border: '#e6e8ec',
    borderSubtle: '#eef0f3',
    text: '#16181d',
    textSecondary: '#5b6170',
    textTertiary: '#8a909c',
    chartGrid: '#eef0f3',
    chartAxis: '#8a909c',
  },
  dark: {
    bgLayout: '#0e0f13',
    bgContainer: '#15171c',
    bgElevated: '#1c1e24',
    bgSider: '#121317',
    border: '#272a31',
    borderSubtle: '#1f2127',
    text: '#e8e9ed',
    textSecondary: '#a1a6b2',
    textTertiary: '#6f7582',
    chartGrid: '#23262d',
    chartAxis: '#7d8390',
  },
} as const;

export const usePalette = () => PALETTE[useThemeMode().mode];
