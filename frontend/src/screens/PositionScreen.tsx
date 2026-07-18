import React from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useAppSelector } from '../store';
import { api } from '../api/client';
import { colors, font, spacing } from '../theme';
import { Card, Money, SectionTitle, StatRow } from '../components/ui';
import { DailySummary, PositionRecord } from '../types';

/** Position — live open position detail + position history with summaries. */
export default function PositionScreen() {
  const snapshot = useAppSelector((s) => s.status.snapshot);
  const [rows, setRows] = React.useState<PositionRecord[]>([]);
  const [summary, setSummary] = React.useState<DailySummary | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  const load = React.useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await api.getPositions();
      setRows(data.recent);
      setSummary(data.summary);
    } catch {
      /* offline — pull to retry */
    }
    setRefreshing(false);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const pos = snapshot?.position ?? null;

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={{ padding: spacing.lg }}
      data={rows}
      keyExtractor={(item) => String(item.id)}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={colors.text} />}
      ListHeaderComponent={
        <>
          <Card>
            <SectionTitle>Live Position</SectionTitle>
            {pos ? (
              <>
                <Text style={styles.symbol}>{pos.symbol}</Text>
                <StatRow label="Qty" value={String(pos.qty)} />
                <StatRow label="Entry" value={pos.entryPrice.toFixed(2)} />
                <StatRow label="LTP" value={pos.ltp.toFixed(2)} color={colors.blue} />
                <StatRow label="Highest" value={pos.highest.toFixed(2)} color={colors.purple} />
                <StatRow label="Trailing SL" value={pos.currentSl.toFixed(2)} color={colors.amber} />
                <View style={styles.pnlRow}>
                  <Text style={{ color: colors.text, fontWeight: '600' }}>Open PnL</Text>
                  <Money value={pos.pnl} size={font.title} />
                </View>
              </>
            ) : (
              <Text style={styles.dim}>Flat — no open position</Text>
            )}
          </Card>

          {summary && (
            <Card>
              <SectionTitle>Today</SectionTitle>
              <StatRow label="Closed trades" value={String(summary.trades_count)} />
              <StatRow label="Wins / Losses" value={`${summary.wins} / ${summary.losses}`} />
              <View style={styles.pnlRow}>
                <Text style={{ color: colors.text, fontWeight: '600' }}>Realized PnL</Text>
                <Money value={summary.gross_pnl} size={font.title} />
              </View>
            </Card>
          )}
          <SectionTitle>History</SectionTitle>
        </>
      }
      ListEmptyComponent={<Text style={styles.dim}>No positions yet</Text>}
      renderItem={({ item }) => (
        <Card style={{ marginBottom: spacing.sm }}>
          <View style={styles.histHeader}>
            <Text style={styles.symbol}>{item.symbol}</Text>
            <Money value={item.pnl ?? 0} />
          </View>
          <Text style={styles.dim}>
            {item.date} · {item.option_type} {item.strike} · qty {item.qty} · {item.status}
          </Text>
          <Text style={styles.dim}>
            in {item.entry_price.toFixed(2)} → out {item.exit_price?.toFixed(2) ?? '—'}
            {item.exit_reason ? ` (${item.exit_reason})` : ''}
          </Text>
        </Card>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  symbol: { color: colors.text, fontSize: font.body, fontWeight: '700' },
  dim: { color: colors.textDim, fontSize: font.small, marginTop: 2 },
  pnlRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  histHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
