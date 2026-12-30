import { Drawer, Grid, Layout } from 'antd';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { hasDataAccess, useMe } from '@/api/auth';
import { CommandPalette } from '@/components/search/CommandPalette';
import { PaletteContext } from '@/components/search/palette-context';
import { ErrorBoundary } from '@/components/ui/states';
import { Header } from './Header';
import { ImpersonationBanner } from './ImpersonationBanner';
import { SidebarContent } from './Sidebar';

const COLLAPSE_KEY = 'schaffe.sider.collapsed';

export default function Shell({ children }: { children: ReactNode }) {
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [drawer, setDrawer] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  // the meeting view of the goals is shown to somebody else: no navigation, no search
  const bare = useRouterState({ select: (s) => s.location.pathname === '/goals' && 'meeting' in s.location.search && Boolean(s.location.search.meeting) });
  const searchable = hasDataAccess(useMe().data) && !bare;

  const toggle = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !c;
    });
  }, []);

  useEffect(() => {
    if (!searchable) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchable]);

  const paletteCtx = useMemo(() => ({ open: () => setPaletteOpen(true) }), []);

  return (
    <PaletteContext.Provider value={paletteCtx}>
      <Layout className="k-app" hasSider>
        {!isMobile && !bare && (
          <Layout.Sider width={232} collapsedWidth={64} collapsed={collapsed} trigger={null} className="k-sider" theme="light">
            <SidebarContent collapsed={collapsed} onToggle={toggle} />
          </Layout.Sider>
        )}
        {isMobile && !bare && (
          <Drawer open={drawer} onClose={() => setDrawer(false)} placement="left" size={260} styles={{ body: { padding: 0 } }} closable={false}>
            <SidebarContent collapsed={false} onNavigate={() => setDrawer(false)} />
          </Drawer>
        )}
        <Layout className="k-main">
          <ImpersonationBanner />
          {!bare && <Header isMobile={isMobile} searchable={searchable} onMenu={() => setDrawer(true)} />}
          <Layout.Content className="k-content">
            <ErrorBoundary key={pathname}>{children}</ErrorBoundary>
          </Layout.Content>
        </Layout>
      </Layout>
      {searchable && <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />}
    </PaletteContext.Provider>
  );
}
