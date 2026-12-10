// Fuente por defecto para cualquier <Text> que no especifique otra.
import { Text, TextInput } from 'react-native';
import { font } from './theme';

type WithDefaults = { defaultProps?: { style?: unknown; allowFontScaling?: boolean } };
for (const Comp of [Text, TextInput] as unknown as WithDefaults[]) {
  Comp.defaultProps = Comp.defaultProps || {};
  Comp.defaultProps.style = [{ fontFamily: font.regular }, Comp.defaultProps.style].filter(Boolean);
}
