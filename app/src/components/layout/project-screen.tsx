import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t } from '../../lib/i18n/index.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { EmptyState } from '../states/empty-state.tsx';
import { ErrorState } from '../states/error-state.tsx';
import { LoadingState } from '../states/loading-state.tsx';
import { contentColumn } from './column.ts';
import { withSides } from './screen.tsx';
import { TabHeader } from './tab-header.tsx';

type Ready = { projectId: string; timeZone: string };

/**
 * What every tab needs before it can show anything: the client project it is about. Loading, an error with retry,
 * and "no client projects yet" (staff, no create button: creating one is web only, R6) are handled here once.
 */
export function ProjectGate({
  title,
  children,
}: {
  title: string;
  children: (p: Ready) => ReactNode;
}) {
  const { colors } = useTheme();
  const project = useProject();
  if (project.status === 'ready' && project.project) {
    return <>{children({ projectId: project.project.id, timeZone: project.project.timezone })}</>;
  }
  return (
    <SafeAreaView edges={withSides(['top'])} style={{ flex: 1, backgroundColor: colors.page }}>
      <View style={[contentColumn, { paddingHorizontal: space[4], gap: space[4] }]}>
        <TabHeader title={title} />
        {project.status === 'error' ? (
          <ErrorState error={project.error} onRetry={project.reload} />
        ) : project.status === 'ready' ? (
          <EmptyState
            icon="leads"
            title={t('leads.picker.noneTitle')}
            body={t('leads.picker.noneBody')}
          />
        ) : (
          <LoadingState />
        )}
      </View>
    </SafeAreaView>
  );
}
