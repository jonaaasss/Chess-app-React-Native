import React, { createContext, useContext } from 'react';
import { Text as RNText, StyleSheet, type TextProps, type TextStyle } from 'react-native';
import { fontFamily } from '../theme';

// The app's Text: React Native's Text with Inter as the font. A style's
// fontWeight picks the matching Inter file (Android can't synthesise weights
// of a custom font, and without this every text that only set a fontWeight
// was drawn in Roboto next to Inter). A style with its own fontFamily
// (monospace, an Inter file) is left as it is, and a text nested in another
// text without a weight of its own keeps its parent's font.
const BY_WEIGHT: Record<string, string> = {
  '100': fontFamily.regular,
  '200': fontFamily.regular,
  '300': fontFamily.regular,
  '400': fontFamily.regular,
  normal: fontFamily.regular,
  '500': fontFamily.medium,
  '600': fontFamily.semibold,
  '700': fontFamily.bold,
  bold: fontFamily.bold,
  '800': fontFamily.extrabold,
  '900': fontFamily.extrabold
};

const InsideText = createContext(false);

export const Text = React.forwardRef<React.ComponentRef<typeof RNText>, TextProps>(function Text({ style, ...rest }, ref) {
  const nested = useContext(InsideText);
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  let font: TextStyle | null = null;
  if (!flat.fontFamily) {
    if (flat.fontWeight !== undefined) font = { fontFamily: BY_WEIGHT[String(flat.fontWeight)] ?? fontFamily.regular, fontWeight: 'normal' };
    else if (!nested) font = { fontFamily: fontFamily.regular };
  }
  const text = <RNText ref={ref} {...rest} style={font ? [style, font] : style} />;
  return nested ? text : <InsideText.Provider value>{text}</InsideText.Provider>;
});
