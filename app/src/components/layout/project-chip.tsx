import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useProject } from '../../lib/session/project-context.tsx';
import { Chip } from '../ui/chip.tsx';

/** Staff choose which client project a tab shows; a client user has one, so it never sees this (R6 wording). */
export function ProjectChip() {
  const router = useRouter();
  const project = useProject();
  if (project.status !== 'ready' || !project.canChoose || !project.project) return null;
  return (
    <View style={styles.row}>
      <Chip
        label={project.project.name}
        trailingIcon="down"
        onPress={() => router.push('/project-picker')}
      />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row' } });
