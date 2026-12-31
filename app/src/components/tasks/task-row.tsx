import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Task } from '../../contracts/tasks.ts';
import { dueLabel } from '../../lib/format/due.ts';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { layout, MIN_TARGET, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Hairline } from '../ui/hairline.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// A task: a round "done" control (a 48 point target of its own), the title, the lead it belongs to, and the due time
// in the client project's zone. Overdue is a dot, the word, and the due text: never colour alone.
export const TaskRow = memo(function TaskRow({
  task,
  timeZone,
  busy,
  onOpen,
  onDone,
}: {
  task: Task;
  timeZone: string;
  busy: boolean;
  onOpen: (task: Task) => void;
  onDone: (task: Task) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const large = useLargeText();
  const done = task.doneAt !== null;
  return (
    <View style={styles.row}>
      <Hairline start={MIN_TARGET + layout.line} bottom />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={t('tasks.markDoneRow', { title: task.title })}
        accessibilityState={{ checked: done, disabled: done || busy, busy }}
        disabled={done || busy}
        onPress={() => onDone(task)}
        style={styles.control}
      >
        <View style={[styles.circle, done && styles.circleDone]}>
          {done ? <Icon name="check" size={18} color={colors.accent} /> : null}
        </View>
        {/* The word says what the empty circle does; the row's own label says it to a screen reader. */}
        {done ? null : (
          <Text variant="label" tone="muted" numberOfLines={1}>
            {t('tasks.new.doneShort')}
          </Text>
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          task.title,
          task.leadName,
          task.dueAt ? dueLabel(task.dueAt, timeZone) : null,
          task.overdue ? t('tasks.overdue') : null,
        ]
          .filter(Boolean)
          .join('. ')}
        onPress={() => onOpen(task)}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        <Text variant="bodyStrong">{task.title}</Text>
        <View style={styles.meta}>
          {task.overdue && !done ? <View style={styles.dot} /> : null}
          <Text tone="muted" numberOfLines={large ? undefined : 2} style={styles.metaText}>
            {[
              task.overdue && !done ? t('tasks.overdue') : null,
              task.dueAt ? dueLabel(task.dueAt, timeZone) : null,
              task.leadName,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
      </Pressable>
    </View>
  );
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: layout.line,
      minHeight: 72,
    },
    control: {
      minWidth: MIN_TARGET,
      minHeight: MIN_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
    },
    circle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      borderWidth: 2,
      borderColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    circleDone: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    main: {
      flex: 1,
      minHeight: MIN_TARGET,
      justifyContent: 'center',
      gap: layout.line,
      paddingVertical: space[3],
    },
    pressed: { backgroundColor: colors.hover },
    meta: { flexDirection: 'row', alignItems: 'center', gap: layout.icon },
    metaText: { flexShrink: 1 },
    dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  }),
);
