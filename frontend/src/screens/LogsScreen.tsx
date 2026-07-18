import React from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { api } from '../api/client';
import { useAppDispatch, useAppSelector } from '../store';
import { setLogs } from '../store/logsSlice';
import { colors, font, spacing } from '../theme';

const LEVEL_COLOR: Record<string, string> = {
  error: colors.red,
  warn: colors.amber,
  info: colors.textDim,
};

/** Logs — live journal stream (socket) + history (REST), newest first. */
export default function LogsScreen() {
  const dispatch = useAppDispatch();
  const lines = useAppSelector((s) => s.logs.lines);
  const [refreshing, setRefreshing] = React.useState(false);

  const load = React.useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await api.getLogs(300);
      dispatch(setLogs(data.logs));
    } catch {
      /* pull to retry */
    }
    setRefreshing(false);
  }, [dispatch]);

  React.useEffect(() => {
    void load();
  }, [load]);

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={{ padding: spacing.md }}
      data={lines}
      keyExtractor={(item, index) => `${item.id ?? 'live'}-${item.ts}-${index}`}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={colors.text} />}
      ListEmptyComponent={<Text style={styles.dim}>No logs yet</Text>}
      renderItem={({ item }) => (
        <View style={styles.line}>
          <Text style={[styles.level, { color: LEVEL_COLOR[item.level] ?? colors.textDim }]}>
            {item.level.toUpperCase().padEnd(5)}
          </Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.msg}>
              {item.module ? `[${item.module}] ` : ''}
              {item.message}
            </Text>
            <Text style={styles.ts}>{item.ts}</Text>
          </View>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  line: {
    flexDirection: 'row',
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  level: { fontSize: font.small, fontWeight: '800', width: 48, fontFamily: 'monospace' },
  msg: { color: colors.text, fontSize: font.small },
  ts: { color: colors.textDim, fontSize: 10, marginTop: 1 },
  dim: { color: colors.textDim, textAlign: 'center', marginTop: spacing.xl },
});
