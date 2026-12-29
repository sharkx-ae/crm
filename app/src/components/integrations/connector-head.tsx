import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { HealthState } from '../../contracts/common.ts';
import { layout } from '../../theme/theme.ts';
import { SourceMark } from '../leads/source-mark.tsx';
import { CardHead } from '../ui/card-head.tsx';
import { HealthPill } from './health-pill.tsx';

/**
 * The head of a connector's card and of a row in Connections (M24 S6): the mark, then the name with its health at the
 * end of the same line, and under them what the card says about it.
 */
export function ConnectorHead({
  platform,
  markSize,
  belowMark,
  name,
  status,
  children,
}: {
  platform: string;
  markSize: number;
  /** A second picture under the mark, so that it takes no room from the name. */
  belowMark?: ReactNode;
  name: string;
  status: HealthState;
  children?: ReactNode;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.marks}>
        <SourceMark source={platform} size={markSize} />
        {belowMark}
      </View>
      <View style={styles.text}>
        <CardHead title={name} end={<HealthPill status={status} />} lines={0} />
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: layout.picture },
  marks: { alignItems: 'center', gap: layout.line },
  text: { flex: 1, gap: layout.line },
});
