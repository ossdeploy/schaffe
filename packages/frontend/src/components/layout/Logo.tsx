import { tr } from '@/lib/i18n';
export function Logo({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="k-logo">
      <img src="/logo.svg" width={28} height={28} alt="" />
      {!collapsed && <span className="k-logo-text">{tr('Schaffe')}</span>}
    </div>
  );
}
