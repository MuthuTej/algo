import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppSelector } from '../store';
import { api } from '../api/client';
import { colors, font, spacing } from '../theme';
import { Badge, Card, Money, SectionTitle, StatRow } from '../components/ui';

/**
 * Dashboard — the at-a-glance view required by the spec:
 * broker/feed connectivity, strategy state, current position with
 * entry / LTP / highest / trailing SL / PnL, and today's PnL.
 */
export default function DashboardScreen() {
  const { snapshot, socketConnected } = useAppSelector((s) => s.status);
  const [refreshing, setRefreshing] = React.useState(false);

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await api.getStatus(); // socket 'status' will follow; this is a nudge
    } catch {
      /* backend unreachable — banner already shows it */
    }
    setRefreshing(false);
  }, []);

  const pos = snapshot?.position ?? null;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.text} />}
    >
      {!socketConnected && (
        <Card style={{ borderColor: colors.red }}>
          <Text style={{ color: colors.red, fontWeight: '700' }}>
            Not connected to backend — check API_BASE_URL in src/config.ts
          </Text>
        </Card>
      )}

      <Card>
        <SectionTitle>Connections</SectionTitle>
        <View style={styles.badgeRow}>
          <Badge label="Broker" on={snapshot?.brokerConnected ?? false} />
          <Badge label="Feed" on={snapshot?.feedConnected ?? false} />
          <Badge label="Socket" on={socketConnected} />
          {snapshot?.paperTrading && (
            <Badge label="PAPER" on colorOn={colors.amber} />
          )}
          {snapshot?.killSwitch && <Badge label="KILL SWITCH" on colorOn={colors.red} />}
        </View>
      </Card>

      <Card>
        <SectionTitle>Strategy State</SectionTitle>
        <Text style={styles.stateText}>{snapshot?.state ?? '—'}</Text>
        <StatRow label="Trades today" value={String(snapshot?.tradesToday ?? 0)} />
        <View style={styles.pnlRow}>
          <Text style={styles.statLabelBig}>Today's PnL</Text>
          <Money value={snapshot?.todayPnl ?? 0} size={font.big} />
        </View>
      </Card>

      <Card>
        <SectionTitle>Current Position</SectionTitle>
        {pos ? (
          <>
            <Text style={styles.symbol}>
              {pos.symbol} <Text style={{ color: colors.textDim }}>×{pos.qty}</Text>
            </Text>
            <StatRow label="Entry" value={pos.entryPrice.toFixed(2)} />
            <StatRow label="LTP" value={pos.ltp.toFixed(2)} color={colors.blue} />
            <StatRow label="Highest" value={pos.highest.toFixed(2)} color={colors.purple} />
            <StatRow label="Trailing SL" value={pos.currentSl.toFixed(2)} color={colors.amber} />
            <View style={styles.pnlRow}>
              <Text style={styles.statLabelBig}>Open PnL</Text>
              <Money value={pos.pnl} size={font.title} />
            </View>
          </>
        ) : (
          <Text style={styles.dim}>No open position</Text>
        )}
      </Card>

      <Card>
        <SectionTitle>Armed Legs (09:20 1-min candle)</SectionTitle>
        {snapshot?.legs?.length ? (
          snapshot.legs.map((leg) => (
            <View key={leg.optionType} style={styles.legRow}>
              <Text style={[styles.legType, { color: leg.optionType === 'CE' ? colors.green : colors.red }]}>
                {leg.optionType}
              </Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.legSymbol}>{leg.symbol}</Text>
                <Text style={styles.dim}>
                  open {leg.candleOpen ?? '—'} → entry {leg.entryLevel ?? '—'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.legLtp}>{leg.ltp?.toFixed(2) ?? '—'}</Text>
                <Text style={[styles.dim, leg.triggered && { color: colors.amber }]}>
                  {leg.triggered ? 'consumed' : 'armed'}
                </Text>
              </View>
            </View>
          ))
        ) : (
          <Text style={styles.dim}>Legs arm at 09:21 IST on trading days</Text>
        )}
      </Card>

      <Text style={styles.footer}>Updated {snapshot?.updatedAt ?? '—'}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap' },
  stateText: {
    color: colors.blue,
    fontSize: font.title,
    fontWeight: '800',
    marginBottom: spacing.sm,
    letterSpacing: 1,
  },
  symbol: { color: colors.text, fontSize: font.body, fontWeight: '700', marginBottom: spacing.sm },
  pnlRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  statLabelBig: { color: colors.text, fontSize: font.body, fontWeight: '600' },
  dim: { color: colors.textDim, fontSize: font.body },
  legRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  legType: { fontSize: font.title, fontWeight: '900', width: 40 },
  legSymbol: { color: colors.text, fontSize: font.small, fontWeight: '600' },
  legLtp: { color: colors.text, fontSize: font.body, fontVariant: ['tabular-nums'] },
  footer: { color: colors.textDim, fontSize: font.small, textAlign: 'center', marginVertical: spacing.lg },
});
