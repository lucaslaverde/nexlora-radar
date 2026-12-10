import React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { initials } from '@/lib/geo';
import { colors, font, radius, shadow } from '@/lib/theme';

export function Avatar({
  name,
  color,
  size = 46,
  ring,
  elevated,
  photo,
}: {
  name: string;
  color: string;
  size?: number;
  ring?: string;
  elevated?: boolean;
  /** Foto de perfil; si falta, se muestran las iniciales sobre el color. */
  photo?: string | null;
}) {
  // Como en Life360: la foto va en un círculo con un aro del color de la persona.
  const ringColor = ring ?? (photo ? color : undefined);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: ringColor ? Math.max(2, size * 0.055) : 0,
        borderColor: ringColor,
        overflow: 'hidden',
        ...(elevated ? shadow(1) : null),
      }}
    >
      {photo ? (
        <Image source={{ uri: photo }} style={{ width: '100%', height: '100%', borderRadius: size / 2 }} resizeMode="cover" />
      ) : (
        <Text style={{ color: '#fff', fontFamily: font.extrabold, fontSize: size * 0.38, letterSpacing: -0.3 }}>{initials(name)}</Text>
      )}
    </View>
  );
}

type BtnProps = {
  title: string;
  onPress?: () => void;
  onLongPress?: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  color?: string;
};

export function Button({ title, onPress, onLongPress, variant = 'primary', loading, disabled, style, small, color }: BtnProps) {
  const solid = variant === 'primary' || variant === 'danger';
  const bg = variant === 'primary' ? colors.primary : variant === 'danger' ? colors.danger : variant === 'secondary' ? colors.primarySoft : 'transparent';
  const fg = color ?? (solid ? '#fff' : colors.primary);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        {
          backgroundColor: bg,
          paddingVertical: small ? 10 : 16,
          paddingHorizontal: small ? 16 : 20,
          borderRadius: radius.pill,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.45 : pressed ? 0.9 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
          ...(solid && !disabled ? shadow(1) : null),
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={{ color: fg, fontFamily: font.bold, fontSize: small ? 14 : 16, letterSpacing: 0.1 }}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label?: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 7 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput placeholderTextColor={colors.faint} style={[styles.input, style]} {...rest} />
    </View>
  );
}

export function Card({ children, style, flat }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; flat?: boolean }) {
  return <View style={[styles.card, flat ? styles.cardFlat : null, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.section}>{children}</Text>;
}

export function Row({
  left,
  title,
  subtitle,
  right,
  onPress,
}: {
  left?: React.ReactNode;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.row, pressed && onPress ? { opacity: 0.7 } : null]}>
      {left}
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.rowSub} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Battery({ level, charging }: { level: number | null; charging: boolean | null }) {
  if (level == null) return null;
  const pct = Math.round(level * 100);
  const c = charging ? colors.success : pct <= 15 ? colors.danger : pct <= 30 ? colors.warning : colors.muted;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      <Text style={{ fontSize: 12 }}>{charging ? '⚡' : pct <= 20 ? '🪫' : '🔋'}</Text>
      <Text style={{ color: c, fontSize: 13, fontFamily: font.bold }}>{pct}%</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  label: { fontSize: 13, fontFamily: font.semibold, color: colors.textSoft },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: font.medium,
    color: colors.text,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    ...shadow(1),
  },
  cardFlat: { backgroundColor: colors.primaryTint, shadowOpacity: 0, elevation: 0 },
  section: {
    fontSize: 12,
    fontFamily: font.extrabold,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: 22,
    marginBottom: 10,
    marginLeft: 4,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowTitle: { fontSize: 16, fontFamily: font.bold, color: colors.text },
  rowSub: { fontSize: 13, fontFamily: font.regular, color: colors.muted, marginTop: 2 },
  screen: { flex: 1, backgroundColor: colors.bg },
  h1: { fontSize: 28, fontFamily: font.extrabold, color: colors.text, letterSpacing: -0.5 },
  p: { fontSize: 15, fontFamily: font.regular, color: colors.muted, lineHeight: 22 },
});
