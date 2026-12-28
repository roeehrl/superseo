import { useFonts } from '@superseo/ui';
import { Slot } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

/** Around every address. The screens and the frame around them come through the routes inside. */
export default function RootLayout() {
  const ready = useFonts();
  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <Slot />
    </SafeAreaProvider>
  );
}
