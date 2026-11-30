// Fraunces for large titles: only this one weight's file is bundled (the
// package's main entry would pull in every weight). To change the weight,
// change this import line only; it is registered as fontFamilies.display.
import { Fraunces_500Medium as FrauncesDisplayFile } from '@expo-google-fonts/fraunces/500Medium';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { getApiBaseUrl } from '../src/api/client';
import { AuthProvider, useAuth } from '../src/auth/AuthProvider';
import { clearBreathTracks } from '../src/features/session/audio/trackFiles';
import { ActiveSessionProvider } from '../src/state/ActiveSessionContext';
import { colors, fontFamilies } from '../src/theme/tokens';
import { removeLegacyIdentity } from '../src/utils/legacyCleanup';
import {
  initNotificationChannel,
  initNotificationHandler,
  refreshReminderBatch,
} from '../src/utils/reminders';

// Shows the thrown message (e.g. a missing/placeholder API URL in a release
// build) on screen instead of the app just closing.
export { ErrorBoundary } from 'expo-router';

// A screen outside every guard stays reachable: `index` routes by status, and
// `auth/callback` must open whatever the status is. When a guard turns false,
// Expo Router drops those screens from history and returns to `index`.
function RootStack() {
  const { status } = useAuth();

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="auth/callback" />

      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="onboarding/welcome" />
        <Stack.Screen name="onboarding/how-it-works" />
        <Stack.Screen name="onboarding/build-habit" />
      </Stack.Protected>

      <Stack.Protected guard={status === 'signedIn'}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="session-player" />
        <Stack.Screen name="create-pattern" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="reminder" />
        <Stack.Screen name="change-password" />
      </Stack.Protected>

      <Stack.Protected guard={status === 'recovery'}>
        <Stack.Screen name="reset-password" />
      </Stack.Protected>

      <Stack.Protected guard={status === 'linkConfirm'}>
        <Stack.Screen name="auth/signed-in" />
      </Stack.Protected>

      <Stack.Protected guard={status === 'offlineRestore'}>
        <Stack.Screen name="offline-restore" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  // Fail fast and visibly on a misconfigured release build; a no-op in dev.
  getApiBaseUrl();

  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    [fontFamilies.display]: FrauncesDisplayFile,
  });

  useEffect(() => {
    initNotificationHandler();
    // The channel must exist before the reminder batch is (re)scheduled on it.
    // Every cold start tops the 30-day batch back up, and moves installs that
    // still have the old single DAILY reminder onto the batch.
    void initNotificationChannel().then(refreshReminderBatch);
    void removeLegacyIdentity();
    // Voice tracks left from a crash or a killed app (never throws).
    clearBreathTracks();

    // ...and so does every return to the foreground.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshReminderBatch();
    });
    return () => sub.remove();
  }, []);

  // A font that fails to load must not leave the app on a blank screen: with
  // an error, carry on and let the system font stand in.
  if (!fontsLoaded && !fontError) {
    // Keep the same dark background so there's no flash of a different
    // color while the DESIGN.md typeface loads.
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ActiveSessionProvider>
          <StatusBar style="light" />
          <RootStack />
        </ActiveSessionProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
