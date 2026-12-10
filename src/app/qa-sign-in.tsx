import { Redirect } from 'expo-router';

// Unlisted tester entry (issue 120). WebAuthGate shows the password form on this path;
// once signed in, send the tester to the normal start screen.
export default function QaSignInRoute() {
  return <Redirect href="/" />;
}
