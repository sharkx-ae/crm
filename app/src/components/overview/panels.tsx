import { Pressable, StyleSheet, View } from 'react-native';
import type { LeadStatus } from '../../contracts/common.ts';
import type { OverviewResponse } from '../../contracts/reports.ts';
import {
  attention,
  type FoldedSource,
  foldSourceRows,
  type StageRow,
  sourceRows,
  stageRows,
} from '../../lib/format/overview-panels.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { SourceTag, sourceName } from '../leads/source-tag.tsx';
import { StatusLabel, statusColors } from '../leads/status-label.tsx';
import { Card } from '../ui/card.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

type Recent = OverviewResponse['recent'][number];

// R13 panels, phone order: Needs attention (staff), Stage snapshot, Leads by source, Recent leads. Each one has its
// own empty line, never a blank card. Counts only, no per-manager data, no funnel (PRD hide list).

function Counter({ label, value, onPress }: { label: string; value: number; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${value}`}
      onPress={onPress}
      style={({ pressed }) => [styles.counter, pressed && styles.pressed]}
    >
      <Text variant="numeral">{value}</Text>
      <View style={styles.counterLabel}>
        <Text tone="muted" style={styles.flex}>
          {label}
        </Text>
        <Icon name="forward" size={20} color={colors.inkMuted} />
      </View>
    </Pressable>
  );
}

/** Staff only: new leads past the first-reply target, and open tasks past their time. */
export function NeedsAttention({
  data,
  onSlowReplies,
  onOverdueTasks,
}: {
  data: OverviewResponse;
  onSlowReplies: () => void;
  onOverdueTasks: () => void;
}) {
  const styles = useStyles();
  const a = attention(data);
  if (!a) return null;
  return (
    <View style={styles.panel}>
      <Text variant="section">{t('overview.attention.title')}</Text>
      <View style={styles.counters}>
        <Counter
          label={t('overview.attention.slowReplies')}
          value={a.slowReplies}
          onPress={onSlowReplies}
        />
        <Counter
          label={t('overview.attention.overdueTasks')}
          value={a.overdueTasks}
          onPress={onOverdueTasks}
        />
      </View>
    </View>
  );
}

/** One segmented bar and a row per stage (count and share). A row opens Leads on that status. */
export function StageSnapshot({
  by,
  onOpen,
}: {
  by: OverviewResponse['byStatus'];
  onOpen: (status: LeadStatus) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { total, rows } = stageRows(by);
  return (
    <Card style={styles.panel}>
      <Text variant="section">{t('overview.stage.title')}</Text>
      {total === 0 ? (
        <Text tone="muted">{t('overview.stage.empty')}</Text>
      ) : (
        <>
          <View
            style={styles.bar}
            accessible
            accessibilityLabel={rows
              .map((r) => `${t(`leads.status.${r.status}`)} ${r.count}`)
              .join(', ')}
          >
            {rows
              .filter((r) => r.count > 0)
              .map((r) => (
                <View
                  key={r.status}
                  style={{ flex: r.count, backgroundColor: statusColors(colors)[r.status] }}
                />
              ))}
          </View>
          {rows.map((r) => (
            <StageLine key={r.status} row={r} onPress={() => onOpen(r.status)} />
          ))}
        </>
      )}
    </Card>
  );
}

function StageLine({ row, onPress }: { row: StageRow; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t(`leads.status.${row.status}`)}. ${row.count}. ${row.share}%`}
      onPress={onPress}
      style={({ pressed }) => [styles.line, pressed && styles.pressed]}
    >
      <StatusLabel status={row.status} />
      <View style={styles.flex} />
      <Text variant="bodyStrong">{row.count}</Text>
      <Text tone="muted" style={styles.share}>
        {row.share}%
      </Text>
    </Pressable>
  );
}

/**
 * Ranked bars with a stacked row under each: leads, MQL, SQL and the SQL rate (M10 S5). A row opens Leads filtered by
 * that source; more sources than five fold into "Other (n sources)", which has nothing to open.
 */
export function SourcesPanel({
  quality,
  onOpen,
}: {
  quality: OverviewResponse['sourceQuality'];
  onOpen: (source: string) => void;
}) {
  const styles = useStyles();
  const rows = foldSourceRows(sourceRows(quality));
  const max = Math.max(1, ...rows.map((r) => r.leads));
  return (
    <Card style={styles.panel}>
      <Text variant="section">{t('overview.sources.title')}</Text>
      {rows.length === 0 ? (
        <Text tone="muted">{t('overview.sources.empty')}</Text>
      ) : (
        rows.map((r) => (
          <SourceLine
            key={r.kind === 'other' ? 'other' : r.source}
            row={r}
            max={max}
            onPress={r.kind === 'source' ? () => onOpen(r.source) : undefined}
          />
        ))
      )}
    </Card>
  );
}

function SourceLine({
  row,
  max,
  onPress,
}: {
  row: FoldedSource;
  max: number;
  onPress?: () => void;
}) {
  const styles = useStyles();
  const name =
    row.kind === 'other' ? t('overview.sources.other', { n: row.sources }) : sourceName(row.source);
  const label = t('overview.sources.row', {
    source: name,
    leads: row.leads,
    mql: row.mql,
    sql: row.sql,
    rate: row.sqlRate,
  });
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `${label} ${t('overview.sources.open')}` : label}
      accessible
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.source, onPress && pressed && styles.pressed]}
    >
      <View style={styles.sourceTop}>
        {row.kind === 'other' ? (
          <Text numberOfLines={1}>{name}</Text>
        ) : (
          <SourceTag source={row.source} />
        )}
        <Text variant="bodyStrong">{row.leads}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.max(2, (row.leads / max) * 100)}%` }]} />
      </View>
      <Text variant="label" tone="muted">
        {t('overview.sources.detail', { mql: row.mql, sql: row.sql, rate: row.sqlRate })}
      </Text>
    </Pressable>
  );
}

/** The latest ten leads as stacked cards: name, source, campaign, status, time. A card opens the lead. */
export function RecentLeads({
  rows,
  onOpen,
  onAll,
}: {
  rows: Recent[];
  onOpen: (id: string) => void;
  onAll: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.panel}>
      <Text variant="section">{t('overview.recent.title')}</Text>
      {rows.length === 0 ? (
        <Card>
          <Text tone="muted">{t('overview.recent.empty')}</Text>
        </Card>
      ) : (
        rows.map((r) => <RecentCard key={r.id} row={r} onPress={() => onOpen(r.id)} />)
      )}
      {rows.length > 0 ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('overview.recent.all')}
          onPress={onAll}
          style={styles.all}
        >
          <Text tone="accent">{t('overview.recent.all')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function RecentCard({ row, onPress }: { row: Recent; onPress: () => void }) {
  const styles = useStyles();
  const name = row.name ?? t('leads.detail.unnamed');
  const when = timeAgo(row.createdAt);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        sourceName(row.source),
        row.campaign,
        t(`leads.status.${row.status}`),
        when,
      ]
        .filter(Boolean)
        .join('. ')}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.sourceTop}>
        <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
          {name}
        </Text>
        <Text tone="muted" numberOfLines={1}>
          {when}
        </Text>
      </View>
      <View style={styles.meta}>
        <SourceTag source={row.source} />
        <StatusLabel status={row.status} />
      </View>
      {row.campaign ? (
        <Text tone="muted" numberOfLines={1}>
          {row.campaign}
        </Text>
      ) : null}
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    flex: { flex: 1 },
    panel: { gap: space[3] },
    pressed: { backgroundColor: colors.hover },
    counters: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
    counter: {
      flexGrow: 1,
      flexBasis: 140,
      minHeight: MIN_TARGET,
      gap: space[1],
      padding: space[4],
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
    },
    counterLabel: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
    bar: {
      flexDirection: 'row',
      height: 12,
      borderRadius: 6,
      overflow: 'hidden',
      gap: 2,
      backgroundColor: colors.raised,
    },
    line: {
      minHeight: MIN_TARGET,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
    },
    share: { minWidth: 44, textAlign: 'end' },
    source: { gap: space[1] },
    sourceTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space[3],
    },
    track: { height: 8, borderRadius: 4, backgroundColor: colors.raised, overflow: 'hidden' },
    fill: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
    card: {
      gap: space[2],
      padding: space[4],
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
    },
    meta: { flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' },
    all: { minHeight: MIN_TARGET, justifyContent: 'center', alignSelf: 'flex-start' },
  }),
);
