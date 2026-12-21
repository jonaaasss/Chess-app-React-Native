// Chess Playbook design tokens (design overhaul 2026-12-13; rules in
// docs/DESIGN.md). The palette is taken from the app logo: its navy
// (#071126), its green knight (#138349) and its gold (#EE9524), with the
// cream of its pages (#FDF3E6) for selected controls. Dark UI: the higher a
// layer sits, the lighter it is (bg < surface < surfaceHigh < control).
// Contrast is checked against WCAG AA: text ≥ 4.5:1 on the layer it sits on.

export const colors = {
  // Layers, darkest to lightest.
  bg: '#071126', // the app background: the logo's navy
  surface: '#101B30', // cards, list rows, panels, dialogs, bottom bars
  surfaceHigh: '#17243B', // a panel inside a card, a selected row
  control: '#1F2E4A', // secondary buttons, chips, nav buttons, segmented tracks, icon circles
  controlPressed: '#2A3D5E',
  field: '#0A1529', // text inputs and text boxes (recessed)
  border: 'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.16)',
  scrim: 'rgba(2,6,16,0.68)', // behind dialogs

  textPrimary: '#F2F4F8',
  textSecondary: '#A6B0C3',
  textTertiary: '#7E8AA1',

  // Brand green (the logo's knight): constructive actions, "correct", yours.
  primary: '#138349',
  primaryPressed: '#0E6B3B',
  onPrimary: '#ffffff',
  primaryText: '#2FB86A', // green as text or an icon on a dark layer
  primarySubtle: 'rgba(19,131,73,0.18)', // a selected or "current" fill

  // Brand gold (the logo's book edge): retry, hints, warnings, highlights.
  gold: '#F09A26',
  goldPressed: '#D4841A',
  onGold: '#1A1206',
  goldSubtle: 'rgba(240,154,38,0.16)',
  // The gold chess moves are printed in, in note text.
  logoGold: '#F2A33A',

  // Cream (the logo's pages): the selected option of a segmented control.
  cream: '#FDF3E6',
  onCream: '#101B30',

  danger: '#DC2626',
  onDanger: '#ffffff',
  dangerPressed: '#B91C1C',
  // Danger as text or an outline on a dark layer (the solid red is for fills).
  dangerText: '#F47C7C',
  dangerSubtle: 'rgba(220,38,38,0.14)',

  // Move colours in the opening Summary: a move that is always the same
  // (c3), one that depends on the opponent (?Bd3) — red is dangerText (!c3).
  moveSure: '#4ade80',
  moveMaybe: '#fb923c',

  evalRight: '#138349',
  evalWrong: '#dc2626',

  // The inverse surface of the snackbar.
  inverse: '#E9EDF4',
  onInverse: '#071126',
  inverseAction: '#0E6B3B',

  // The cburnett king art always outlines in black (white king: white fill
  // + black outline; black king: black fill + white detail lines), so a
  // single mid-tone badge — lighter than the app's near-black surfaces,
  // darker than white — reads both pieces clearly instead of favoring one.
  pieceBadgeBg: '#46526A',

  // A popup card's own background where the board behind it should still
  // read through (the Plan arrow-note popup, the end-of-card Overview popup).
  popupCard: 'rgba(16,27,48,0.92)'
};

// The mark of each card type in lists and headers: icon colour on its tint.
export const modeColors = {
  summary: { fg: '#F2A33A', bg: 'rgba(240,154,38,0.16)' },
  plan: { fg: '#2FB86A', bg: 'rgba(19,131,73,0.20)' },
  reactions: { fg: '#7EB8F2', bg: 'rgba(126,184,242,0.15)' },
  others: { fg: '#A6B0C3', bg: 'rgba(166,176,195,0.14)' }
} as const;

// 4pt base grid (Material convention).
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32
};

export const radius = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999
};

// One family everywhere: Inter. `Text` from src/components/AppText.tsx maps a
// style's fontWeight to the matching Inter file, so `fontWeight: '600'` is
// Inter SemiBold on every screen (Android draws Roboto otherwise).
export const fontFamily = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  extrabold: 'Inter_800ExtraBold'
};

export const type = {
  display: { fontSize: 28, lineHeight: 34, fontFamily: fontFamily.extrabold, letterSpacing: -0.5 },
  h1: { fontSize: 22, lineHeight: 28, fontFamily: fontFamily.bold, letterSpacing: -0.3 },
  h2: { fontSize: 17, lineHeight: 22, fontFamily: fontFamily.semibold, letterSpacing: -0.2 },
  body: { fontSize: 15, lineHeight: 22, fontFamily: fontFamily.regular },
  bodyStrong: { fontSize: 15, lineHeight: 22, fontFamily: fontFamily.semibold },
  label: { fontSize: 14, lineHeight: 20, fontFamily: fontFamily.semibold },
  caption: { fontSize: 13, lineHeight: 18, fontFamily: fontFamily.medium },
  micro: { fontSize: 11.5, lineHeight: 14, fontFamily: fontFamily.semibold, letterSpacing: 0.8, textTransform: 'uppercase' as const }
};

// Android's documented minimum (48dp) — this app is Android-only.
export const touchTarget = 48;

export const arrowColors: Record<'green' | 'darkGreen' | 'orange' | 'darkOrange' | 'red' | 'darkRed' | 'blue' | 'darkBlue' | 'purple' | 'darkPurple' | 'teal' | 'darkTeal', string> = {
  green: '#7CDB8A',
  darkGreen: '#2F9E44',
  orange: '#F5B266',
  darkOrange: '#D9730D',
  red: '#F27C7C',
  darkRed: '#C92A2A',
  blue: '#7EB8F2',
  darkBlue: '#1C64C8',
  purple: '#C9A2F5',
  darkPurple: '#7A3FC7',
  teal: '#6EE0D2',
  darkTeal: '#0E8A80'
};

// The base colours and, under each, its dark tint — the palette's two rows.
export const BASE_ARROW_COLORS = ['green', 'orange', 'red', 'blue'] as const;
export const DARK_TINT = { green: 'darkGreen', orange: 'darkOrange', red: 'darkRed', blue: 'darkBlue', purple: 'darkPurple', teal: 'darkTeal' } as const;
// The order Plan/Summary study asks for the colour groups: each colour, then its tint.
export const ARROW_COLOR_ORDER = ['green', 'darkGreen', 'orange', 'darkOrange', 'red', 'darkRed', 'blue', 'darkBlue'] as const;
// Readable names for the study status line ("Dark green arrows: 1 of 2").
// The ghost Summary (GhostSummaryView): green for the most played
// variation, then one colour per other variation, most played first.
export const ghostColors = {
  main: '#2F9E44',
  variations: ['#D9730D', '#1C64C8', '#C92A2A', '#7A3FC7', '#D6337F']
};

export const ARROW_COLOR_NAMES: Record<keyof typeof arrowColors, string> = {
  green: 'Green',
  darkGreen: 'Dark green',
  orange: 'Orange',
  darkOrange: 'Dark orange',
  red: 'Red',
  darkRed: 'Dark red',
  blue: 'Blue',
  darkBlue: 'Dark blue',
  purple: 'Threat',
  darkPurple: 'Threat',
  teal: 'My threat',
  darkTeal: 'My threat'
};

// Distinct from arrowColors.blue (a paler, pastel shade meant for the
// user's own annotations) — an engine suggestion needs to read as clearly
// not a hand-drawn arrow, even when the board also has blue plan/other
// arrows on it.
export const engineColors = {
  best: '#3B82F6',
  alt: '#94a3b8'
};

// Marks where a recorded line branches (the board editor's numbered
// continuations, Study's variant callouts). A hue of its own, so it never
// reads as one of the four annotation colors or as an engine suggestion.
export const variationColor = '#B592F2';

export const boardStyles: { light: string; dark: string }[] = [
  { light: '#e9edcc', dark: '#6a9455' },
  { light: '#e8cfa4', dark: '#97643f' },
  { light: '#cfd8e3', dark: '#5c6b7a' }
];
