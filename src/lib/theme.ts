import type { TextStyle, ViewStyle } from 'react-native';

// Paleta: morado premium (la seña de identidad de las apps de familia) sobre
// fondos muy claros y neutros, con acentos semánticos cuidados.
export const colors = {
  primary: '#6C4CF1',
  primaryDark: '#5636D6',
  primaryDeep: '#3A1F9E',
  primarySoft: '#ECE8FE',
  primaryTint: '#F5F2FF',

  danger: '#F0384B',
  dangerSoft: '#FDEBED',
  success: '#12B886',
  successSoft: '#E4F8F0',
  warning: '#F7971E',
  warningSoft: '#FFF3DF',
  info: '#2F7DF6',
  infoSoft: '#E7F0FE',

  bg: '#F4F4FB', // fondo general, un pelín lavanda
  bgElevated: '#FFFFFF',
  card: '#FFFFFF',

  text: '#15162B', // casi negro con tinte violeta
  textSoft: '#3D3F57',
  muted: '#8A8DA6',
  faint: '#B9BCD0',
  border: '#EAEAF4',
  hairline: '#F0F0F7',

  mapBg: '#EDEDF2',
  white: '#FFFFFF',
  black: '#15162B',
};

// Colores de avatar: vivos pero armónicos entre ellos.
export const AVATAR_COLORS = [
  '#6C4CF1',
  '#12B886',
  '#FF7A59',
  '#2F7DF6',
  '#E64980',
  '#F7971E',
  '#17B8C4',
  '#F0384B',
  '#9B6DFF',
  '#2BB673',
];

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

// Tipografía: Plus Jakarta Sans. Cada peso es una familia propia (así se
// cargan en Expo), por eso usamos fontFamily en vez de fontWeight.
export const font = {
  regular: 'Jakarta_400Regular',
  medium: 'Jakarta_500Medium',
  semibold: 'Jakarta_600SemiBold',
  bold: 'Jakarta_700Bold',
  extrabold: 'Jakarta_800ExtraBold',
};

// Escala de texto lista para usar (incluye la fuente correcta).
export const type: Record<string, TextStyle> = {
  h1: { fontFamily: font.extrabold, fontSize: 28, color: colors.text, letterSpacing: -0.5 },
  h2: { fontFamily: font.bold, fontSize: 22, color: colors.text, letterSpacing: -0.3 },
  h3: { fontFamily: font.bold, fontSize: 18, color: colors.text, letterSpacing: -0.2 },
  title: { fontFamily: font.bold, fontSize: 16, color: colors.text },
  body: { fontFamily: font.regular, fontSize: 15, color: colors.text },
  bodyMuted: { fontFamily: font.regular, fontSize: 15, color: colors.muted, lineHeight: 22 },
  label: { fontFamily: font.semibold, fontSize: 13, color: colors.muted },
  caption: { fontFamily: font.medium, fontSize: 12, color: colors.muted },
  overline: { fontFamily: font.bold, fontSize: 12, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.8 },
};

// Sombras suaves y en capas (dan sensación de app cuidada).
export const shadow = (level: 1 | 2 | 3 = 1): ViewStyle => {
  const map = {
    1: { shadowOpacity: 0.06, shadowRadius: 10, elevation: 2, offset: 3 },
    2: { shadowOpacity: 0.1, shadowRadius: 18, elevation: 6, offset: 8 },
    3: { shadowOpacity: 0.16, shadowRadius: 28, elevation: 14, offset: 12 },
  }[level];
  return {
    shadowColor: '#1B1150',
    shadowOpacity: map.shadowOpacity,
    shadowRadius: map.shadowRadius,
    shadowOffset: { width: 0, height: map.offset },
    elevation: map.elevation,
  };
};
