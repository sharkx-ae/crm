import { StyleSheet, View } from 'react-native';
import type { InboxNumber } from '../../contracts/inbox.ts';
import { t } from '../../lib/i18n/index.ts';
import { attentionLines, importing } from '../../lib/inbox/notices.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Notice } from '../states/notice.tsx';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';

const MAX_IMPORTING = 2;

// Under the tabs while a number imports its history (M10 S3): "Importing chats from {number}", the percentage and a thin
// bar. Hidden at 100%. Follows web/src/components/inbox/sync-bar.tsx.
export function ImportStrip({ numbers }: { numbers: readonly InboxNumber[] }) {
  const styles = useStyles();
  const large = useLargeText();
  const list = importing(numbers);
  if (list.length === 0) return null;
  return (
    <View style={styles.strip}>
      {list.slice(0, MAX_IMPORTING).map((n) => {
        const title = t('inbox.sync.title', { number: n.name });
        return (
          <View key={n.id} style={styles.item}>
            <View style={styles.line}>
              <Text variant="label" numberOfLines={large ? undefined : 1} style={styles.grow}>
                {title}
              </Text>
              <Text variant="label" tone="muted">
                {t('inbox.sync.progress', { pct: n.pct })}
              </Text>
            </View>
            <View
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={title}
              accessibilityValue={{ min: 0, max: 100, now: n.pct }}
              style={styles.track}
            >
              <View style={[styles.fill, { width: `${n.pct}%` }]} />
            </View>
          </View>
        );
      })}
      {list.length > MAX_IMPORTING ? (
        <Text variant="label" tone="muted">
          {t('inbox.sync.more', { n: list.length - MAX_IMPORTING })}
        </Text>
      ) : null}
    </View>
  );
}

// Above the list when a number needs attention: one Notice with the number and the reason. Whoever may open the
// integrations gets a button to the WhatsApp screen (reconnect, disconnect); others are told where to fix it.
export function AttentionNotice({
  numbers,
  onOpen,
}: {
  numbers: readonly InboxNumber[];
  onOpen?: () => void;
}) {
  const styles = useStyles();
  const { lines, overflow } = attentionLines(numbers, {
    missed: (number) => t('inbox.banner.missed', { number }),
    declined: (number) => t('inbox.banner.declined', { number }),
    unhealthy: (number, n) =>
      t('inbox.banner.unhealthy', {
        number,
        reason: n.healthReason
          ? t(`inbox.numbers.reason.${n.healthReason}`)
          : t(`inbox.numbers.health.${n.health}`),
      }),
    more: (n) => t('inbox.banner.more', { n }),
  });
  if (lines.length === 0) return null;
  const text = [
    ...lines,
    overflow > 0 ? t('inbox.banner.more', { n: overflow }) : null,
    onOpen ? null : t('inbox.banner.fix'),
  ]
    .filter(Boolean)
    .join('\n');
  if (!onOpen) return <Notice icon="alert" text={text} />;
  return (
    <View style={styles.attention}>
      <Notice icon="alert" text={text} />
      <Button label={t('inbox.banner.open')} onPress={onOpen} />
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    attention: { gap: space[2] },
    strip: {
      gap: space[2],
      padding: space[3],
      borderRadius: radius.control,
      backgroundColor: colors.accentSoft,
      borderWidth: 1,
      borderColor: colors.pillEdge,
    },
    item: { gap: space[1] },
    line: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space[3],
    },
    grow: { flex: 1 },
    track: { height: 6, borderRadius: 3, backgroundColor: colors.line, overflow: 'hidden' },
    fill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  }),
);
