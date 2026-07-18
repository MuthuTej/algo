import React from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { api } from '../api/client';
import { useAppSelector } from '../store';
import { colors, font, spacing } from '../theme';
import { Card } from '../components/ui';
import { TradeRecord } from '../types';

/** Trades — every fill (entries + exits), newest first, live refresh on order events. */
export default function TradesScreen() {
  const lastOrder = useAppSelector((s) => s.orders.updates[0]);
  const [trades, setTrades] = React.useState<TradeRecord[]>([]);
  const [refreshing, setRefreshing] = React.useState(false);

  const load = React.useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await api.getTrades(200);
      setTrades(data.trades);
    } catch {
      /* pull to retry */
    }
    setRefreshing(false);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load, lastOrder]);

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={{ padding: spacing.lg }}
      data={trades}
      keyExtractor={(item) => String(item.id)}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={colors.text} />}
      ListEmptyComponent={<Text style={styles.dim}>No trades recorded yet</Text>}
      renderItem={({ item }) => (
        <Card style={{ marginBottom: spacing.sm }}>
          <View style={styles.row}>
            <Text
              style={[styles.side, { color: item.side === 'BUY' ? colors.green : colors.red }]}
            >
              {item.side}
            </Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.symbol}>{item.symbol}</Text>
              <Text style={styles.dim}>
                {item.date} {item.time} · qty {item.qty}
                {item.reason ? ` · ${item.reason}` : ''}
              </Text>
              {item.order_id && (
                <Text style={styles.dim}>
                  #{item.order_id} · {item.order_status}
                </Text>
              )}
            </View>
            <Text style={styles.price}>{item.price.toFixed(2)}</Text>
          </View>
        </Card>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  side: { fontSize: font.body, fontWeight: '900', width: 48 },
  symbol: { color: colors.text, fontSize: font.small, fontWeight: '700' },
  price: { color: colors.text, fontSize: font.body, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dim: { color: colors.textDim, fontSize: font.small, marginTop: 2 },
});
