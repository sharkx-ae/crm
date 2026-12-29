import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useProject } from '../../lib/session/project-context.tsx';
import { ProjectIcon } from '../clients/project-icon.tsx';
import { Chip } from '../ui/chip.tsx';

/** Whoever has more than one client project chooses which one a tab shows (R6 wording, R17); with one, this is hidden. */
export function ProjectChip() {
  const router = useRouter();
  const project = useProject();
  if (project.status !== 'ready' || !project.canChoose || !project.project) return null;
  return (
    <View style={styles.row}>
      <Chip
        label={project.project.name}
        leading={<ProjectIcon project={project.project} size={22} />}
        trailingIcon="down"
        onPress={() => router.push('/project-picker')}
      />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row' } });
