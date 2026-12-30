import { App as AntApp, ConfigProvider, theme } from 'antd';
import deDE from 'antd/locale/de_DE';
import 'dayjs/locale/de';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { initialThemeMode, PALETTE, ThemeContext, THEME_STORAGE_KEY, type ThemeMode } from './theme-context';
import { lang } from '@/lib/i18n';

const FONT = "'Inter Variable', Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const PRIMARY = '#4f46e5';
const picker = deDE.DatePicker!;
/** Dates stay YYYY-MM-DD, as in the rest of the app. */
const GERMAN = { ...deDE, DatePicker: { ...picker, lang: { ...picker.lang, fieldDateFormat: 'YYYY-MM-DD', fieldDateTimeFormat: 'YYYY-MM-DD HH:mm' } } };

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(initialThemeMode);

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, m);
    } catch {
      /* ignore */
    }
  }, []);
  const toggle = useCallback(() => setMode(mode === 'dark' ? 'light' : 'dark'), [mode, setMode]);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
  }, [mode]);

  const p = PALETTE[mode];
  const dark = mode === 'dark';
  const antTheme = useMemo(
    () => ({
      algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
      hashed: false,
      cssVar: { prefix: 'ant' },
      token: {
        colorPrimary: dark ? '#6d67f0' : PRIMARY,
        colorInfo: dark ? '#6d67f0' : PRIMARY,
        colorLink: dark ? '#8b86f5' : PRIMARY,
        colorBgLayout: p.bgLayout,
        colorBgContainer: p.bgContainer,
        colorBgElevated: p.bgElevated,
        colorBorder: p.border,
        colorBorderSecondary: p.borderSubtle,
        colorText: p.text,
        colorTextSecondary: p.textSecondary,
        colorTextTertiary: p.textTertiary,
        fontFamily: FONT,
        fontSize: 13,
        borderRadius: 8,
        borderRadiusLG: 10,
        controlHeight: 32,
        wireframe: false,
        boxShadowTertiary: dark ? '0 1px 2px rgba(0,0,0,.4)' : '0 1px 2px rgba(16,24,40,.04)',
      },
      components: {
        Layout: { siderBg: p.bgSider, headerBg: p.bgContainer, bodyBg: p.bgLayout, headerPadding: '0 20px', headerHeight: 56 },
        Menu: {
          itemBg: 'transparent',
          subMenuItemBg: 'transparent',
          itemHeight: 34,
          itemBorderRadius: 7,
          itemMarginInline: 8,
          itemSelectedBg: dark ? 'rgba(109,103,240,.16)' : 'rgba(79,70,229,.08)',
          itemSelectedColor: dark ? '#b7b4fa' : PRIMARY,
          itemColor: p.textSecondary,
          itemHoverBg: dark ? 'rgba(255,255,255,.05)' : 'rgba(16,24,40,.04)',
          activeBarBorderWidth: 0,
        },
        Table: {
          headerBg: dark ? '#181a20' : '#fafbfc',
          headerColor: p.textSecondary,
          headerSplitColor: 'transparent',
          rowHoverBg: dark ? 'rgba(255,255,255,.03)' : '#f7f8fb',
          cellPaddingBlock: 9,
          cellPaddingInline: 10,
          bodySortBg: 'transparent',
          headerSortActiveBg: dark ? '#1c1e24' : '#f3f4f6',
          headerSortHoverBg: dark ? '#1c1e24' : '#f3f4f6',
          borderColor: p.borderSubtle,
        },
        Card: { headerFontSize: 14, headerHeight: 46, paddingLG: 18 },
        Tag: { defaultBg: dark ? '#22252c' : '#f3f4f6' },
        Tabs: { horizontalMargin: '0 0 12px 0' },
        Segmented: { itemSelectedBg: p.bgContainer, trackBg: dark ? '#1c1e24' : '#eef0f3' },
      },
    }),
    [dark, p],
  );

  const ctx = useMemo(() => ({ mode, setMode, toggle }), [mode, setMode, toggle]);

  return (
    <ThemeContext.Provider value={ctx}>
      <ConfigProvider locale={lang === 'de' ? GERMAN : undefined} theme={antTheme} componentSize="middle">
        <AntApp>{children}</AntApp>
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}
