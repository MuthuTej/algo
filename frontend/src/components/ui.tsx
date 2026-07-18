import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { colors, font, spacing } from '../theme';

/** Shared building blocks: Card, Badge, StatRow, PrimaryButton, Money. */

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function Badge({ label, on, colorOn = colors.green, colorOff = colors.red }: {
  label: string;
  on: boolean;
  colorOn?: string;
  colorOff?: string;
}) {
  const color = on ? colorOn : colorOff;
  return (
    <View style={[styles.badge, { borderColor: color }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

export function StatRow({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.statRow}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

export function Money({ value, size = font.body }: { value: number; size?: number }) {
  const color = value > 0 ? colors.green : value < 0 ? colors.red : colors.textDim;
  const sign = value > 0 ? '+' : '';
  return (
    <Text style={{ color, fontSize: size, fontVariant: ['tabular-nums'], fontWeight: '700' }}>
      {sign}₹{Math.abs(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
      {value < 0 ? '' : ''}
    </Text>
  );
}

export function PrimaryButton({
  title,
  onPress,
  color = colors.blue,
  disabled,
  loading,
}: {
  title: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
  loading?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.button, { backgroundColor: color, opacity: disabled || loading ? 0.5 : 1 }]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
    >
      {loading ? (
        <ActivityIndicator color={colors.bg} />
      ) : (
        <Text style={styles.buttonText}>{title}</Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  sectionTitle: {
    color: colors.textDim,
    fontSize: font.small,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: spacing.sm,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    marginRight: spacing.sm,
    marginBottom: spacing.xs,
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
  badgeText: { fontSize: font.small, fontWeight: '700' },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  statLabel: { color: colors.textDim, fontSize: font.body },
  statValue: {
    color: colors.text,
    fontSize: font.body,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  button: {
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginVertical: spacing.xs,
  },
  buttonText: { color: colors.bg, fontWeight: '800', fontSize: font.body },
});
