import { LanguageSwitch } from '@/components/layout/LanguageSwitch';
import type { ReactNode } from 'react';
import { CardSkeleton, NotFound, QueryError } from '@/components/ui/states';

/** Frame of the public pages: no navigation, no search, nothing of the app for people who are signed in. */
export function CareersLayout({ company, children }: { company?: string; children: ReactNode }) {
  return (
    <div className="k-careers">
      {company && (
        <header>
          <span>{company}</span>
          <LanguageSwitch />
        </header>
      )}
      <main>{children}</main>
    </div>
  );
}

/** Loading, failed or not there. */
export function CareersState({ query, what }: { query: { isPending: boolean; error: unknown; refetch: () => unknown }; what: string }) {
  return (
    <CareersLayout>
      {query.isPending ? <CardSkeleton rows={8} /> : query.error ? <QueryError error={query.error} onRetry={() => void query.refetch()} /> : <NotFound what={what} />}
    </CareersLayout>
  );
}
