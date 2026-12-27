import { StyleSheet, View } from 'react-native';
import { useProject } from '../../lib/session/project-context.tsx';
import { Text } from '../ui/text.tsx';

// The header title of a Workspace or Setup screen (M13 S1): the screen's name with the client project it is about under
// it. Agency and Admin screens keep the plain title. Use it as `headerTitle: () => <ProjectTitle title={...} />`.
export function ProjectTitle({ title }: { title: string }) {
  const project = useProject();
  const name = project.status === 'ready' ? project.project?.name : undefined;
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={name ? `${title}. ${name}` : title}
      style={styles.box}
    >
      <Text variant="section" numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {title}
      </Text>
      {name ? (
        <Text tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {name}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ box: { maxWidth: 260 } });
