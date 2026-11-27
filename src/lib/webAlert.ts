// En la web, Alert.alert de React Native no muestra nada. Aquí lo sustituimos por los
// cuadros del navegador (alert/confirm) para que todas las confirmaciones funcionen igual.
import { Alert, Platform, type AlertButton } from 'react-native';

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    const text = [title, message].filter(Boolean).join('\n\n');
    const list = buttons ?? [];
    if (list.length <= 1) {
      window.alert(text);
      list[0]?.onPress?.();
      return;
    }
    const cancel = list.find((b) => b.style === 'cancel');
    const action = [...list].reverse().find((b) => b !== cancel) ?? list[list.length - 1];
    if (window.confirm(`${text}\n\n[Aceptar = ${action.text ?? 'Sí'}]`)) action.onPress?.();
    else cancel?.onPress?.();
  };
}
