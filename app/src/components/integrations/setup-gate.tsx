import { useRouter } from 'expo-router';
import { Fragment, type ReactNode, useState } from 'react';
import { t } from '../../lib/i18n/index.ts';
import { connectorView } from '../../lib/integrations/open-connection.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { Screen } from '../layout/screen.tsx';
import { EmptyState } from '../states/empty-state.tsx';
import { ProjectGate } from './project-gate.tsx';

/** Another client project is open than the one a screen was opened for: say so, and the way back. */
function WrongProject() {
  const router = useRouter();
  return (
    <Screen edges={['bottom']}>
      <EmptyState
        icon="plug"
        title={t('integrations.wrongProject.title')}
        body={t('integrations.wrongProject.body')}
        actionLabel={t('integrations.wrongProject.back')}
        onAction={() => (router.canGoBack() ? router.back() : router.replace('/integrations'))}
      />
    </Screen>
  );
}

/**
 * The gate of a setup screen (M16 S3). The screen belongs to one client project: the one it was opened for, or else the
 * first one it showed. When another becomes the chosen one, everything the screen held (the choices, the drafts, the key)
 * goes with its child, so it is never shown under, or saved to, the other project.
 */
export function SetupGate({
  wanted,
  children,
}: {
  wanted: string | undefined;
  children: (projectId: string) => ReactNode;
}) {
  const project = useProject();
  const current = project.status === 'ready' ? project.project?.id : undefined;
  const [pinned, setPinned] = useState(wanted);
  if (!pinned && current) setPinned(current);
  if (connectorView(project, pinned) === 'wrongProject') return <WrongProject />;
  return <ProjectGate>{(id) => <Fragment key={id}>{children(id)}</Fragment>}</ProjectGate>;
}
