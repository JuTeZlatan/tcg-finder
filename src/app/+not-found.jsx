import { Redirect } from 'expo-router';

// Lien vers une page qui n'existe pas (ancienne notification, lien mal recopié) : retour à l'accueil.
export default function NotFound() {
  return <Redirect href="/" />;
}
