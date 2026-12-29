import { Fragment, type ReactNode, useRef } from 'react';
import { t } from '../../lib/i18n/index.ts';
import { settledProject } from '../../lib/session/project-choice.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { Screen } from '../layout/screen.tsx';
import { EmptyState } from '../states/empty-state.tsx';
import { ErrorState } from '../states/error-state.tsx';
import { LoadingState } from '../states/loading-state.tsx';

/**
 * Like ProjectGate, but the form stays while the client project is read again (a new time zone or website): without this
 * the reload would throw away what the other form on the screen holds. Another client project starts a new form.
 */
export function KeptProject({ children }: { children: (projectId: string) => ReactNode }) {
  const project = useProject();
  const held = useRef<string | null>(null);
  held.current = settledProject(held.current, {
    signedIn: true, // RequireRoute takes the screen away at sign-out, and this ref with it
    status: project.status,
    projectId: project.status === 'ready' ? (project.project?.id ?? null) : null,
  });
  if (held.current) return <Fragment key={held.current}>{children(held.current)}</Fragment>;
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
