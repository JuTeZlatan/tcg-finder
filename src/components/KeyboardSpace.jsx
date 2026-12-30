// Écran avec des champs à remplir : s'arrête au-dessus du clavier, pour que le champ touché et les boutons du bas
// restent accessibles (Android récent ne réduit plus la page tout seul).
import { KeyboardAvoidingView } from 'react-native';

export default function KeyboardSpace({ children }) {
  return <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">{children}</KeyboardAvoidingView>;
}
