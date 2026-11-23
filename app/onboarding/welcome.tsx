import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Wordmark } from '../../src/components/Wordmark';
import { text } from '../../src/features/home/styles';
import { onboardingLayout } from '../../src/features/onboarding/layout';
import { BACKDROP_BOTTOM, MIST_BACKGROUND, ScreenBackdrop } from '../../src/features/profile/ScreenBackdrop';
import { colors, radii, spacing, typography } from '../../src/theme/tokens';
import { setOnboardingComplete } from '../../src/utils/onboarding';

// Screen 1/3. Same look as the sign-in screens: the mist backdrop and the
// shared primary button style (inversePrimary to onPrimaryFixedVariant, white
// sentence-case label, >=6.47:1 per AUDIT-2.md). No panels or glow circles.
// The Relief wordmark image sits above one sentence (16 / 24, white), and the
// pair is centred as a block between the top bar and the Next button; the
// sentence is the screen reader's heading. Only Skip stays in the top bar.
async function skipToSignUp() {
  await setOnboardingComplete();
  router.replace('/signup');
}

export default function WelcomeScreen() {
  return (
    <View style={styles.root}>
      <ScreenBackdrop painting={MIST_BACKGROUND} />

      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <Pressable onPress={skipToSignUp} hitSlop={8}>
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        </View>

        <View style={[onboardingLayout.body, styles.centredBody]}>
          <View style={styles.brandBlock}>
            <Wordmark />
            <Text style={styles.sentence} accessibilityRole="header" maxFontSizeMultiplier={1.6}>
              Guided breathing to calm your mind in minutes.
            </Text>
          </View>
        </View>

        <View style={onboardingLayout.footer}>
          <Pressable
            onPress={() => router.push('/onboarding/how-it-works')}
            style={({ pressed }) => [styles.nextButton, pressed && styles.nextButtonPressed]}
          >
            <LinearGradient
              colors={[colors.inversePrimary, colors.onPrimaryFixedVariant]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.nextButtonGradient}
            >
              <Text style={styles.nextButtonText}>Next</Text>
            </LinearGradient>
          </Pressable>
          {/* Same height as build-habit's "Enable reminders", so Next sits where Get started does. */}
          <View style={onboardingLayout.secondarySlot} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BACKDROP_BOTTOM,
  },
  safeArea: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.marginMobile,
    height: 56,
  },
  skipText: {
    ...text.link,
    color: colors.onSurfaceVariant,
  },
  // Centres the wordmark + sentence between the top bar and the footer. The
  // extra bottom padding lifts the block a little above the true middle, so
  // it reads as centred (the top bar above is lighter than the button below).
  centredBody: {
    justifyContent: 'center',
    paddingTop: spacing.base * 2,
    paddingBottom: spacing.base * 7,
  },
  brandBlock: {
    alignItems: 'center',
    gap: spacing.base * 3,
  },
  // 16 / 24 white. Narrow enough to break into two even lines.
  sentence: {
    ...text.body,
    fontSize: 16,
    lineHeight: 24,
    color: '#ffffff',
    textAlign: 'center',
    maxWidth: 280,
  },
  nextButton: {
    width: '100%',
    borderRadius: radii.full,
  },
  nextButtonPressed: {
    opacity: 0.85,
  },
  nextButtonGradient: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    paddingVertical: spacing.base * 2,
    borderRadius: radii.full,
  },
  nextButtonText: {
    ...typography.headlineLgMobile,
    fontSize: 16,
    lineHeight: 24,
    color: '#ffffff',
  },
});
