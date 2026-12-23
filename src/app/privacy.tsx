import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { PrivacyNotice } from '@/components/privacy-notice';

export default function PrivacyPage() {
  const router = useRouter();
  return <SafeAreaView style={{ flex: 1 }}><PrivacyNotice close={() => router.canGoBack() ? router.back() : router.replace('/')} /></SafeAreaView>;
}
