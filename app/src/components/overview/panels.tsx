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
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { cardShell, layout, MIN_TARGET, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { SourceMark } from '../leads/source-mark.tsx';
import { SourceTag, sourceName } from '../leads/source-tag.tsx';
import { StatusLabel, statusColors } from '../leads/status-label.tsx';
import { Card } from '../ui/card.tsx';
import { CardHead } from '../ui/card-head.tsx';
import { KpiGrid } from '../ui/kpi-tile.tsx';
import { Section } from '../ui/section.tsx';
import { Text } from '../ui/text.tsx';

type Recent = OverviewResponse['recent'][number];

const LOGO = 24;

// R13 panels, phone order: Needs attention (staff), Stage snapshot, Leads by source, Recent leads. Each one has its
// own empty line, never a blank card. Counts only, no per-manager data, no funnel (PRD hide list).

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
  const a = attention(data);
  if (!a) return null;
  return (
    <Section title={t('overview.attention.title')} variant="section">
      <KpiGrid
        tiles={[
          {
            key: 'slowReplies',
            label: t('overview.attention.slowReplies'),
            value: String(a.slowReplies),
            spoken: `${t('overview.attention.slowRepliesName')}: ${a.slowReplies}`,
            onPress: onSlowReplies,
          },
          {
            key: 'overdueTasks',
            label: t('overview.attention.overdueTasks'),
            value: String(a.overdueTasks),
            onPress: onOverdueTasks,
          },
        ]}
      />
    </Section>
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
    <Card>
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
          <View>
            {rows.map((r) => (
              <StageLine key={r.status} row={r} onPress={() => onOpen(r.status)} />
            ))}
          </View>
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
      {/* The pill keeps its own width inside this box, so the row can set it level with its numbers. */}
      <View style={styles.flex}>
        <StatusLabel status={row.status} />
      </View>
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
    <Card>
      <Text variant="section">{t('overview.sources.title')}</Text>
      {rows.length === 0 ? (
        <Text tone="muted">{t('overview.sources.empty')}</Text>
      ) : (
        <View style={styles.sources}>
          {rows.map((r) => (
            <SourceLine
              key={r.kind === 'other' ? 'other' : r.source}
              row={r}
              max={max}
              onPress={r.kind === 'source' ? () => onOpen(r.source) : undefined}
            />
          ))}
        </View>
      )}
    </Card>
  );
}

// A logo, then one column for the name, the bar and the numbers, so all three start on the same edge (M24 S3). "Other"
// has no logo and keeps its place empty.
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
  const large = useLargeText();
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
      <View style={styles.logo}>
        {row.kind === 'source' ? <SourceMark source={row.source} size={LOGO} /> : null}
      </View>
      <View style={styles.sourceColumn}>
        <View style={styles.sourceTop}>
          <Text variant="bodyStrong" style={styles.flex}>
            {name}
          </Text>
          <Text variant="bodyStrong">{row.leads}</Text>
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.max(2, (row.leads / max) * 100)}%` }]} />
        </View>
        <View style={large ? styles.numbersStacked : styles.numbers}>
          <View style={styles.counts}>
            <Text variant="label">{t('overview.sources.mql', { n: row.mql })}</Text>
            <Text variant="label">{t('overview.sources.sql', { n: row.sql })}</Text>
          </View>
          <Text variant="label">{t('overview.sources.rate', { rate: row.sqlRate })}</Text>
        </View>
      </View>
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
    <Section title={t('overview.recent.title')} variant="section">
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
    </Section>
  );
}

function RecentCard({ row, onPress }: { row: Recent; onPress: () => void }) {
  const styles = useStyles();
  const large = useLargeText();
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
      <CardHead title={name} end={<Text tone="muted">{when}</Text>} />
      <View style={styles.facts}>
        <View style={styles.meta}>
          <SourceTag source={row.source} />
          <StatusLabel status={row.status} />
        </View>
        {row.campaign ? (
          <Text tone="muted" numberOfLines={large ? undefined : 1}>
            {row.campaign}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    flex: { flex: 1 },
    pressed: { backgroundColor: colors.hover },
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
      gap: layout.group,
    },
    share: { minWidth: 44, textAlign: 'end' },
    sources: { gap: space[5] },
    source: { flexDirection: 'row', gap: layout.picture },
    logo: { width: LOGO },
    sourceColumn: { flex: 1, gap: layout.icon },
    sourceTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: layout.picture,
    },
    track: { height: 6, borderRadius: 3, backgroundColor: colors.raised, overflow: 'hidden' },
    fill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
    numbers: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      columnGap: layout.picture,
    },
    numbersStacked: { alignItems: 'flex-start', gap: layout.line },
    counts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: layout.picture },
    card: cardShell(colors),
    facts: { gap: layout.line },
    meta: { flexDirection: 'row', alignItems: 'center', gap: layout.icon, flexWrap: 'wrap' },
    all: { minHeight: MIN_TARGET, justifyContent: 'center', alignSelf: 'flex-start' },
  }),
);
