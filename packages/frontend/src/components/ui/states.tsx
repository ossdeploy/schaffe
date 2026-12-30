import { Button, Empty, Result, Skeleton } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ApiError } from '@/api/client';
import { tr } from '@/lib/i18n';

export function EmptyState({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      styles={{ image: { height: 48 } }}
      description={
        <div>
          <div style={{ fontWeight: 550 }}>{title}</div>
          {description && <div className="k-muted" style={{ marginTop: 2 }}>{description}</div>}
        </div>
      }
    >
      {action}
    </Empty>
  );
}

export function QueryError({ error, onRetry, compact }: { error: unknown; onRetry?: () => void; compact?: boolean }) {
  const msg = error instanceof Error ? error.message : String(error);
  const status = error instanceof ApiError ? error.status : undefined;
  return (
    <Result
      status={status === 404 ? '404' : 'warning'}
      style={compact ? { padding: 16 } : undefined}
      title={status === 404 ? tr('Not found') : tr('Could not load data')}
      subTitle={msg}
      extra={
        onRetry && (
          <Button icon={<ReloadOutlined />} onClick={onRetry}>
            {tr('Retry')}
          </Button>
        )
      }
    />
  );
}

export function NotFound({ what }: { what: string }) {
  return <Result status="404" title={tr(`${what} not found`)} subTitle={tr('It may have been removed, or the link is wrong.')} />;
}

export function CardSkeleton({ rows = 4 }: { rows?: number }) {
  return <Skeleton active title={false} paragraph={{ rows }} />;
}

interface EBProps {
  children: ReactNode;
  fallback?: (err: Error, reset: () => void) => ReactNode;
}

export class ErrorBoundary extends Component<EBProps, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI error', error, info.componentStack);
  }
  reset = () => this.setState({ error: null });
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);
    return (
      <Result
        status="error"
        title={tr('Something went wrong')}
        subTitle={error.message}
        extra={
          <Button type="primary" onClick={this.reset}>
            {tr('Try again')}
          </Button>
        }
      />
    );
  }
}
