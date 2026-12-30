// Textes et champs de saisie dans la police de l'appli (Instrument Sans, app.json). Les lettres qu'elle n'a pas (chinois,
// japonais, coréen) sont dessinées par la police du téléphone. À utiliser partout à la place de ceux de React Native.
import { Text as NativeText, TextInput as NativeTextInput } from 'react-native';
import { FONT } from '../lib/theme';

const font = { fontFamily: FONT };

export const Text = ({ style, ...props }) => <NativeText {...props} style={[font, style]} />;
export const TextInput = ({ style, ...props }) => <NativeTextInput {...props} style={[font, style]} />;
