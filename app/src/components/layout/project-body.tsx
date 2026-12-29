import type { ReactNode } from 'react';
import { t } from '../../lib/i18n/index.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { EmptyState } from '../states/empty-state.tsx';
import { ErrorState } from '../states/error-state.tsx';
import { LoadingState } from '../states/loading-state.tsx';
import { Screen } from './screen.tsx';

/**
 * What a pushed Workspace or Setup screen needs first: the chosen client project. ProjectGate does the same for a tab,
 * with the tab header; here the system header is already on screen.
 */
export function ProjectBody({
  children,
}: {
  children: (p: { projectId: string; timeZone: string }) => ReactNode;
}) {
  const project = useProject();
  if (project.status === 'ready' && project.project) {
    return <>{children({ projectId: project.project.id, timeZone: project.project.timezone })}</>;
  }
  return (
    <Screen edges={['bottom']}>
      {project.status === 'loading' ? <LoadingState /> : null}
      {project.status === 'error' ? (
        <ErrorState error={project.error} onRetry={project.reload} />
      ) : null}
      {project.status === 'ready' ? (
        <EmptyState
          icon="leads"
          title={t('leads.picker.noneTitle')}
          body={t('leads.picker.noneBody')}
        />
      ) : null}
    </Screen>
  );
}
