import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { ListCard, ListRow } from '../components/ui/list-row.tsx';
import { isTakenAway } from '../lib/data/refresh-failure.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { t } from '../lib/i18n/index.ts';
import { once, onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';

// What can be done with one client project (M19 S1). Deleting stays on the web (decided 2026-12-27).
function ActionsSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProject();
  const known =
    project.status === 'ready' ? project.options.find((o) => o.id === id)?.name : undefined;
  return known === undefined ? <NewerProject id={id} /> : <Actions id={id} name={known} />;
}

/** One made after sign-in is not in the app's own list yet: its name is read, never called gone unless the api says so. */
function NewerProject({ id }: { id: string }) {
  const { api } = useSession();
  const detail = useResource(id, () => api.project(id));
  if (detail.status === 'ready') return <Actions id={id} name={detail.data.name} />;
  const gone = detail.status === 'error' && isTakenAway(detail.error);
  return (
    <Sheet title={gone ? t('clients.gone') : t('clients.title')}>
      {detail.status === 'loading' ? <LoadingState rows={1} /> : null}
      {detail.status === 'error' && !gone ? (
        <ErrorState error={detail.error} onRetry={detail.reload} />
      ) : null}
    </Sheet>
  );
}

function Actions({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const openProject = useProject().open;
  const stillOpen = useStillOpen();
  const [one] = useState(onceAtATime);
  const [failed, setFailed] = useState(false);
  const open = () =>
    one(async () => {
      setFailed(false);
      const ok = await openProject(id, stillOpen);
      if (!stillOpen()) return;
      if (ok) router.dismissTo('/overview');
      else setFailed(true);
    });
  return (
    <Sheet title={name}>
      <ListCard>
        <ListRow
          first
          action
          icon="overview"
          title={t('clients.actions.open')}
          onPress={() => void open()}
        />
        <ListRow
          action
          icon="edit"
          title={t('clients.actions.edit')}
          onPress={() => router.replace({ pathname: '/client-edit', params: { id } })}
        />
      </ListCard>
      {failed ? <Notice icon="alert" text={t('clients.openFailed')} /> : null}
    </Sheet>
  );
}

function Sheet({ title, children }: { title: string; children: React.ReactNode }) {
  const router = useRouter();
  const [close] = useState(once);
  return (
    <SheetContent
      title={title}
      compact
      footer={<Button label={t('common.cancel')} onPress={() => close(() => router.back())} />}
    >
      {children}
    </SheetContent>
  );
}

export default function ClientActions() {
  return (
    <RequireRoute path="/clients">
      <ActionsSheet />
    </RequireRoute>
  );
}
