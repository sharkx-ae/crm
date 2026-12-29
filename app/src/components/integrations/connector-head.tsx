import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { HealthState } from '../../contracts/common.ts';
import { layout } from '../../theme/theme.ts';
import { SourceMark } from '../leads/source-mark.tsx';
import { CardHead } from '../ui/card-head.tsx';
import { HealthPill } from './health-pill.tsx';

/**
 * The head of a connector's card and of a row in Connections (M24 S6): the name with its health at the end of the same
 * line, over the card's whole width so no word of a name is broken beside "Needs attention" at 360. Under it the
 * platform's small mark (in Connections the client project's picture too) and what the card says about it.
 */
export function ConnectorHead({
  platform,
  picture,
  name,
  status,
  children,
}: {
  platform: string;
  /** A second small picture beside the mark: the client project's, in Connections. */
  picture?: ReactNode;
  name: string;
  status: HealthState;
  children?: ReactNode;
}) {
  return (
    <View style={styles.head}>
      <CardHead title={name} end={<HealthPill status={status} />} lines={0} />
      <View style={styles.row}>
        <SourceMark source={platform} />
        {picture}
        <View style={styles.text}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { gap: layout.line },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: layout.icon },
  text: { flex: 1, gap: layout.line },
});
