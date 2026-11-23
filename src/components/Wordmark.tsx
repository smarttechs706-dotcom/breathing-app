import { Image, StyleSheet } from 'react-native';

import { spacing } from '../theme/tokens';

// The "Relief" wordmark as an image (assets/images/relief-wordmark.png, white
// on transparent, cut from assets/design-reference/relief.png with the stroke
// width kept as drawn). The app's only wordmark image. Used on Home, Welcome
// and the session player's top bar (choose-your-mood, the active session and
// Session Complete). Everywhere else the name is plain text "Relief".
//
// It is an image, so it keeps its size when the phone's text size changes,
// and its box is sized up front, so nothing moves when it loads.

const SOURCE = require('../../assets/images/relief-wordmark.png');

// The PNG is 541 x 247.
export const WORDMARK_ASPECT = 541 / 247;

// THE wordmark width, in dp: change this one number to resize it everywhere.
// 88 dp is about 15% narrower than the Calm reference's mark (about 104 dp),
// so it never looks bigger than the text around it.
export const WORDMARK_WIDTH = 88;

// The size scale, all from WORDMARK_WIDTH. Every screen uses 'md' so the mark
// has the same weight everywhere.
export const WORDMARK_WIDTHS = {
  sm: Math.round(WORDMARK_WIDTH * 0.8),
  md: WORDMARK_WIDTH,
  lg: Math.round(WORDMARK_WIDTH * 1.25),
} as const;
export type WordmarkSize = keyof typeof WORDMARK_WIDTHS;

export function wordmarkHeight(size: WordmarkSize = 'md'): number {
  return Math.round(WORDMARK_WIDTHS[size] / WORDMARK_ASPECT);
}

// The shared top position: the mark's top edge sits this far below the safe
// area's top (the status bar), on every screen that pins it to the top.
export const WORDMARK_TOP = spacing.base * 2;
// Clear space under the mark before the next element.
export const WORDMARK_SPACE_BELOW = spacing.base * 3;

export function Wordmark({
  size = 'md',
  isScreenTitle = false,
}: {
  size?: WordmarkSize;
  // True only where the mark is the screen's title (Home).
  isScreenTitle?: boolean;
}) {
  return (
    <Image
      source={SOURCE}
      style={[styles.image, { width: WORDMARK_WIDTHS[size], height: wordmarkHeight(size) }]}
      resizeMode="contain"
      fadeDuration={0}
      accessible
      accessibilityLabel="Relief"
      accessibilityRole={isScreenTitle ? 'header' : 'image'}
    />
  );
}

const styles = StyleSheet.create({
  image: {
    alignSelf: 'center',
  },
});
