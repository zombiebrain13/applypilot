type DashboardShellProps = {
  children: React.ReactNode;
  activeHref?: string;
  title?: string;
  description?: string;
};

export function DashboardShell({ children }: DashboardShellProps) {
  return <>{children}</>;
}
