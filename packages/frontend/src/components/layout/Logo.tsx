export function Logo({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="k-logo">
      <img src="/logo.svg" width={28} height={28} alt="" />
      {!collapsed && <span className="k-logo-text">Kollege</span>}
    </div>
  );
}
