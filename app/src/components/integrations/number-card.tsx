import { StyleSheet, View } from 'react-native';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import { shownPhone } from '../../lib/format/phone.ts';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { layout } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { CardHead } from '../ui/card-head.tsx';
import { Text } from '../ui/text.tsx';
import { HealthPill } from './health-pill.tsx';

/**
 * One WhatsApp number (M16 S5, laid out by M24 S6): its name with its health at the end of the line, the number and
 * what is wrong under it, the chat history, then its buttons. Reconnect takes a whole row and shows only when it is
 * needed; Disconnect and Delete share the next one. Delete is for staff only.
 */
export function NumberCard({
  number: n,
  staff,
  offline,
  onReconnect,
  onDisconnect,
  onDelete,
}: {
  number: WaNumber;
  staff: boolean;
  offline: boolean;
  onReconnect: () => void;
  onDisconnect: () => void;
  onDelete: () => void;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const label = n.label?.trim();
  const canDisconnect = n.health !== 'not_connected';
  // Side by side each takes half of the row, alone the whole of it; with large text they stand under each other.
  const half = large ? undefined : styles.half;
  return (
    <Card>
      <CardHead
        title={label || shownPhone(n.phoneE164)}
        end={<HealthPill status={n.health} />}
        lines={0}
      />
      <View style={styles.lines}>
        {label ? <Text>{shownPhone(n.phoneE164)}</Text> : null}
        {n.healthReason ? (
          <Text tone="muted">{t(`integrations.whatsapp.healthReason.${n.healthReason}`)}</Text>
        ) : null}
        <Text tone="muted">
          {t('integrations.whatsapp.table.sync')}:{' '}
          {t(`integrations.whatsapp.sync.${n.syncState}`, { pct: n.syncPct })}
        </Text>
        {n.syncState === 'syncing' ? (
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: n.syncPct }}
            style={styles.track}
          >
            <View style={[styles.fill, { width: `${n.syncPct}%` }]} />
          </View>
        ) : null}
      </View>
      {n.needsReconnect || canDisconnect || staff ? (
        <View style={styles.actions}>
          {n.needsReconnect ? (
            <Button label={t('integrations.whatsapp.computer.reconnect')} onPress={onReconnect} />
          ) : null}
          {canDisconnect || staff ? (
            <View style={large ? styles.actions : styles.pair}>
              {canDisconnect ? (
                <View style={half}>
                  <Button
                    label={t('integrations.disconnect.button')}
                    disabled={offline}
                    onPress={onDisconnect}
                  />
                </View>
              ) : null}
              {staff ? (
                <View style={half}>
                  <Button
                    variant="danger"
                    label={t('integrations.whatsapp.delete.button')}
                    disabled={offline}
                    onPress={onDelete}
                  />
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    lines: { gap: layout.line },
    actions: { gap: layout.button },
    pair: { flexDirection: 'row', gap: layout.button },
    half: { flex: 1 },
    track: { height: 8, borderRadius: 4, backgroundColor: colors.hover, overflow: 'hidden' },
    fill: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
  }),
);
