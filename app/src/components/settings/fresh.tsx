import type { ReactNode } from 'react';
import { useResource } from '../../lib/data/use-resource.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { Screen } from '../layout/screen.tsx';
import { ErrorState } from '../states/error-state.tsx';
import { LoadingState } from '../states/loading-state.tsx';
import { OfflineNotice } from '../states/offline-banner.tsx';

/** The values of a settings screen, read again each time it opens (M17: the api keeps the last save). */
export function Fresh<T>({
  id,
  load,
  children,
}: {
  id: string;
  load: () => Promise<T>;
  children: (data: T) => ReactNode;
}) {
  const offline = useOffline();
  const res = useResource(id, load);
  if (res.status === 'ready') return <>{children(res.data)}</>;
  return (
    <Screen edges={['bottom']} header={offline ? <OfflineNotice /> : undefined}>
      {res.status === 'loading' ? (
        <LoadingState rows={3} />
      ) : (
        <ErrorState error={res.error} onRetry={res.reload} />
      )}
    </Screen>
  );
}
