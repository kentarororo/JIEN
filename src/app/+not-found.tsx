import { Redirect } from 'expo-router';

// Expo's default unmatched-route page exposes the route directory and raw URL.
export default function NotFound() {
  return <Redirect href="/" />;
}
