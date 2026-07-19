import React from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppSelector } from '../store';
import { api } from '../api/client';
import { colors, font, spacing } from '../theme';
import { Card, PrimaryButton, SectionTitle } from '../components/ui';
import { TradingState } from '../types';

const PIPELINE: TradingState[] = [
  'IDLE',
  'LOGIN',
  'CONNECTED',
  'WAITING_FOR_0930_CANDLE',
  'WAITING_FOR_ENTRY',
  'BUYING',
  'POSITION_OPEN',
  'TRAILING',
  'EXITING',
  'MARKET_CLOSED',
];

/** Strategy — state machine visual + start/stop/squareoff/restart controls. */
export default function StrategyScreen() {
  const snapshot = useAppSelector((s) => s.status.snapshot);
  const [busy, setBusy] = React.useState<string | null>(null);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (err) {
      Alert.alert('Request failed', String((err as Error).message ?? err));
    } finally {
      setBusy(null);
    }
  };

  const testLogin = async () => {
    setBusy('testlogin');
    try {
      const r = await api.testLogin();
      Alert.alert(r.ok ? 'Login OK ✓' : 'Login failed', r.message);
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      Alert.alert('Login failed', e.response?.data?.message ?? e.message ?? 'Unknown error');
    } finally {
      setBusy(null);
    }
  };

  const confirmThen = (title: string, message: string, fn: () => void) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', style: 'destructive', onPress: fn },
    ]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: spacing.lg }}>
      <Card>
        <SectionTitle>State Machine</SectionTitle>
        {PIPELINE.map((state) => {
          const active = snapshot?.state === state;
          return (
            <View key={state} style={styles.stateRow}>
              <View
                style={[styles.stateDot, active && { backgroundColor: colors.green, borderColor: colors.green }]}
              />
              <Text style={[styles.stateName, active && styles.stateActive]}>{state}</Text>
            </View>
          );
        })}
      </Card>

      <Card>
        <SectionTitle>Controls</SectionTitle>
        <PrimaryButton
          title="TEST BROKER LOGIN"
          color={colors.blue}
          loading={busy === 'testlogin'}
          onPress={() => void testLogin()}
        />
        <PrimaryButton
          title="START STRATEGY"
          color={colors.green}
          loading={busy === 'start'}
          onPress={() => run('start', api.startStrategy)}
        />
        <PrimaryButton
          title="STOP (no new entries)"
          color={colors.amber}
          loading={busy === 'stop'}
          onPress={() => run('stop', api.stopStrategy)}
        />
        <PrimaryButton
          title="SQUARE OFF NOW"
          color={colors.red}
          loading={busy === 'squareoff'}
          onPress={() =>
            confirmThen('Square off?', 'Exit any open position at market price.', () =>
              run('squareoff', api.squareOff),
            )
          }
        />
        <PrimaryButton
          title="RESTART ENGINE"
          color={colors.purple}
          loading={busy === 'restart'}
          onPress={() =>
            confirmThen('Restart engine?', 'Re-login and recover the session.', () =>
              run('restart', api.restart),
            )
          }
        />
      </Card>

      <Card>
        <SectionTitle>How the day runs (IST)</SectionTitle>
        <Text style={styles.doc}>09:00 — SmartAPI login, feed connect</Text>
        <Text style={styles.doc}>09:45 — read 09:30 15-min candle (open × 1.20 = entry)</Text>
        <Text style={styles.doc}>ticks — buy ATM CE/PE on entry cross, SL −7%, trail +1%/+1%</Text>
        <Text style={styles.doc}>15:20 — square off everything</Text>
        <Text style={styles.doc}>15:30 — logout, daily summary</Text>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  stateRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5 },
  stateDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginRight: spacing.md,
  },
  stateName: { color: colors.textDim, fontSize: font.body, letterSpacing: 0.5 },
  stateActive: { color: colors.green, fontWeight: '800' },
  doc: { color: colors.textDim, fontSize: font.small, marginBottom: 4 },
});
