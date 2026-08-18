import React from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { api, pingBackend } from '../api/client';
import { getBaseUrl, normalizeBaseUrl, setBaseUrl } from '../api/baseUrl';
import { useAppSelector } from '../store';
import { colors, font, spacing } from '../theme';
import { Card, PrimaryButton, SectionTitle } from '../components/ui';
import { StrategyConfig } from '../types';

/** Numeric fields rendered as editable inputs, with labels + hints. */
const NUMERIC_FIELDS: Array<{ key: keyof StrategyConfig; label: string; hint: string }> = [
  { key: 'lots', label: 'Lots per trade', hint: 'quantity = lots × lot size' },
  { key: 'entryMultiplier', label: 'Entry multiplier', hint: '1.25 = base candle open + 25%' },
  { key: 'initialSlPct', label: 'Initial SL %', hint: '0.03 = 3% below entry' },
  { key: 'trailStepPct', label: 'Trail step %', hint: '0.01 = every +1% of entry' },
  { key: 'trailMovePct', label: 'Trail move %', hint: '0.01 = SL up 1% of entry' },
  { key: 'dailyMaxLoss', label: 'Daily max loss (₹)', hint: 'square off + stop for the day' },
  { key: 'dailyMaxProfit', label: 'Daily profit target (₹)', hint: 'stop trading once reached' },
  { key: 'maxTradesPerDay', label: 'Max trades per day', hint: 'BUY entries' },
];

/** Settings — edit the strategy config stored in the backend DB. */
export default function SettingsScreen() {
  const [config, setConfig] = React.useState<StrategyConfig | null>(null);
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [urlDraft, setUrlDraft] = React.useState(getBaseUrl());
  const [savedUrl, setSavedUrl] = React.useState(getBaseUrl());
  const [testing, setTesting] = React.useState(false);
  const connected = useAppSelector((s) => s.status.socketConnected);

  const load = React.useCallback(async () => {
    try {
      const cfg = await api.getConfig();
      setConfig(cfg);
      const d: Record<string, string> = {};
      for (const f of NUMERIC_FIELDS) d[f.key] = String(cfg[f.key]);
      setDraft(d);
    } catch {
      /* backend offline */
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  /** Persist the URL, re-dial the socket and reload config from the new host. */
  const applyUrl = React.useCallback(
    async (url: string) => {
      const saved = await setBaseUrl(url);
      setSavedUrl(saved);
      setUrlDraft(saved);
      // setBaseUrl notifies the socket, which re-dials on its own.
      await load();
    },
    [load],
  );

  /** Probe /health first so a typo cannot silently strand the app. */
  const testAndSaveUrl = async () => {
    const url = normalizeBaseUrl(urlDraft);
    if (!url) {
      Alert.alert('Backend URL required', 'Enter the address your engine is reachable at.');
      return;
    }
    setTesting(true);
    try {
      const health = await pingBackend(url);
      await applyUrl(url);
      Alert.alert(
        'Connected',
        `${url}\n\nEngine state: ${health.state}\nUptime: ${Math.round(health.uptimeSec / 60)} min`,
      );
    } catch (err) {
      const message = String((err as Error).message ?? err);
      Alert.alert(
        'Could not reach that backend',
        `${url}\n\n${message}\n\nSave it anyway? The engine may just be offline.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save anyway', onPress: () => void applyUrl(url) },
        ],
      );
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (!config) return;
    const patch: Record<string, number> = {};
    for (const f of NUMERIC_FIELDS) {
      const n = Number(draft[f.key]);
      if (!Number.isFinite(n) || n < 0) {
        Alert.alert('Invalid value', `${f.label} must be a non-negative number`);
        return;
      }
      if (n !== (config[f.key] as number)) patch[f.key] = n;
    }
    setSaving(true);
    try {
      const updated = await api.updateConfig(patch);
      setConfig(updated);
      Alert.alert('Saved', 'Config updated');
    } catch (err) {
      Alert.alert('Save failed', String((err as Error).message ?? err));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (key: 'paperTrading' | 'killSwitch' | 'enabled', value: boolean) => {
    if (!config) return;
    if (key === 'paperTrading' && !value) {
      // flipping to LIVE money — make it deliberate
      Alert.alert('Go LIVE?', 'Orders will be sent to Angel One with real money. Are you sure?', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'GO LIVE',
          style: 'destructive',
          onPress: () => void doToggle(key, value),
        },
      ]);
      return;
    }
    await doToggle(key, value);
  };

  const doToggle = async (key: string, value: boolean) => {
    try {
      const updated = await api.updateConfig({ [key]: value });
      setConfig(updated);
    } catch (err) {
      Alert.alert('Update failed', String((err as Error).message ?? err));
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <Card>
          <SectionTitle>Backend</SectionTitle>
          <Text style={styles.hint}>
            Where the engine is running. Stored on this device — change it any time without
            rebuilding the app.
          </Text>
          <TextInput
            style={styles.urlInput}
            value={urlDraft}
            onChangeText={setUrlDraft}
            placeholder="https://algo-engine.onrender.com"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            inputMode="url"
          />
          <View style={styles.urlStatusRow}>
            <View
              style={[styles.dot, { backgroundColor: connected ? colors.green : colors.red }]}
            />
            <Text style={styles.hint}>
              {!savedUrl
                ? 'No backend configured'
                : connected
                  ? `Connected — ${savedUrl}`
                  : `Not connected — ${savedUrl}`}
            </Text>
          </View>
          <PrimaryButton
            title="TEST & SAVE URL"
            onPress={() => void testAndSaveUrl()}
            loading={testing}
            disabled={normalizeBaseUrl(urlDraft) === savedUrl && connected}
          />
        </Card>

        {!config ? (
          <Card>
            <SectionTitle>Strategy</SectionTitle>
            <Text style={styles.hint}>
              {savedUrl
                ? 'Cannot read the config — the engine is unreachable. Check the URL above.'
                : 'Set the backend URL above to load the strategy settings.'}
            </Text>
          </Card>
        ) : (
          <>
            <Card>
              <SectionTitle>Safety</SectionTitle>
              <ToggleRow
                label={`Paper trading ${config.paperTrading ? '(simulated fills)' : ''}`}
                value={config.paperTrading}
                onChange={(v) => void toggle('paperTrading', v)}
                danger={!config.paperTrading}
              />
              <ToggleRow
                label="Kill switch (block + square off)"
                value={config.killSwitch}
                onChange={(v) => void toggle('killSwitch', v)}
                danger={config.killSwitch}
              />
              <ToggleRow
                label="Strategy enabled"
                value={config.enabled}
                onChange={(v) => void toggle('enabled', v)}
              />
            </Card>

            <Card>
              <SectionTitle>Instrument</SectionTitle>
              <Text style={styles.instrument}>
                {config.underlying} (token {config.underlyingToken})
              </Text>
              <Text style={styles.hint}>
                Change underlying via POST /config (underlying, underlyingToken, underlyingSymbol)
              </Text>
            </Card>

            <Card>
              <SectionTitle>Strategy Parameters</SectionTitle>
              {NUMERIC_FIELDS.map((f) => (
                <View key={f.key} style={styles.fieldRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>{f.label}</Text>
                    <Text style={styles.hint}>{f.hint}</Text>
                  </View>
                  <TextInput
                    style={styles.input}
                    keyboardType="decimal-pad"
                    value={draft[f.key] ?? ''}
                    onChangeText={(t) => setDraft((d) => ({ ...d, [f.key]: t }))}
                  />
                </View>
              ))}
              <PrimaryButton title="SAVE PARAMETERS" onPress={() => void save()} loading={saving} />
            </Card>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ToggleRow({
  label,
  value,
  onChange,
  danger,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  danger?: boolean;
}) {
  return (
    <View style={styles.toggleRow}>
      <Text style={[styles.fieldLabel, danger && { color: colors.red }]}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: danger ? colors.red : colors.green, false: colors.border }}
        thumbColor={colors.text}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  fieldLabel: { color: colors.text, fontSize: font.body, fontWeight: '600' },
  urlInput: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginTop: spacing.sm,
    fontSize: font.body,
  },
  urlStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hint: { color: colors.textDim, fontSize: font.small, marginTop: 2 },
  instrument: { color: colors.text, fontSize: font.title, fontWeight: '800' },
  input: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    minWidth: 90,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
