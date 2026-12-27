import type { ReactNode } from 'react';
import { t } from '../../lib/i18n/index.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { Screen } from '../layout/screen.tsx';
import { EmptyState } from '../states/empty-state.tsx';
import { ErrorState } from '../states/error-state.tsx';
import { LoadingState } from '../states/loading-state.tsx';

/** Waits for the chosen client project, and says so when there is none. Its child gets the project's id. */
export function ProjectGate({ children }: { children: (projectId: string) => ReactNode }) {
  const project = useProject();
  if (project.status === 'ready' && project.project) return <>{children(project.project.id)}</>;
  return (
    <Screen edges={['bottom']}>
      {project.status === 'error' ? (
        <ErrorState error={project.error} onRetry={project.reload} />
      ) : project.status === 'ready' ? (
        <EmptyState
          icon="leads"
          title={t('leads.picker.noneTitle')}
          body={t('leads.picker.noneBody')}
        />
      ) : (
        <LoadingState rows={3} />
      )}
    </Screen>
  );
}
