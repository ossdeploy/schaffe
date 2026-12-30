import { MenuOutlined, MoonOutlined, SearchOutlined, SunOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { useThemeMode } from '@/components/providers/theme-context';
import { isMac, usePalette } from '@/components/search/palette-context';
import { LanguageSwitch } from './LanguageSwitch';
import { UserMenu } from './UserMenu';
import { tr } from '@/lib/i18n';

export function Header({ isMobile, searchable, onMenu }: { isMobile: boolean; searchable: boolean; onMenu: () => void }) {
  const { mode, toggle } = useThemeMode();
  const palette = usePalette();
  return (
    <header className="k-header">
      {isMobile && (
        <button type="button" className="k-icon-btn" onClick={onMenu} aria-label={tr('Open navigation')}>
          <MenuOutlined />
        </button>
      )}
      {searchable && (
        <button type="button" className="k-search-trigger" onClick={palette.open}>
          <SearchOutlined />
          <span className="k-search-trigger-text">{tr('Search people, teams…')}</span>
          {!isMobile && <kbd className="k-kbd">{isMac() ? '⌘' : 'Ctrl'} K</kbd>}
        </button>
      )}
      <div style={{ flex: 1 }} />
      <LanguageSwitch />
      <Tooltip title={mode === 'dark' ? tr('Light mode') : tr('Dark mode')}>
        <button type="button" className="k-icon-btn" onClick={toggle} aria-label={tr('Toggle theme')}>
          {mode === 'dark' ? <SunOutlined /> : <MoonOutlined />}
        </button>
      </Tooltip>
      <UserMenu compact={isMobile} />
    </header>
  );
}
