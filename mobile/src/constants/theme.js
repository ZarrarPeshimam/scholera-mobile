// Design tokens: warm cream canvas, purple for actions/selection, neutral white surfaces for information.
// Green = good/complete, amber = late/pending, red = missing/at risk.
// Every screen and component takes its colours, spacing, radii and type from here.

export const colors = {
  background: '#FFFDF5', // main canvas
  backgroundAlt: '#FFF8E7', // secondary warm surface (inset panels, expanded rows)
  card: '#FFFFFF',
  border: '#EEE8DC',
  borderStrong: '#DDD5C4', // inputs, outlined controls
  text: '#29243A',
  textMuted: '#5E586C', // secondary copy (passes 4.5:1 on cream and white)
  textSubtle: '#777184',
  accent: '#7054C8', // primary purple
  accentPressed: '#55409E', // dark purple
  accentSoft: '#F0EBFF', // light purple surface
  accentBorder: '#D9CEF7',
  onAccent: '#FFFFFF',
  track: '#EFE9DA',
};

// Foreground/background pairs for status tones (all pass 4.5:1 for text).
export const tones = {
  neutral: { fg: '#4A4458', bg: '#F5F1E6', border: '#E6DFCF' },
  info: { fg: '#55409E', bg: '#F0EBFF', border: '#D9CEF7' },
  success: { fg: '#1F7550', bg: '#E6F4EC', border: '#BFE3CE' },
  warning: { fg: '#8F5B12', bg: '#FDF1D6', border: '#EDD7A0' },
  danger: { fg: '#B0434B', bg: '#FCEBEC', border: '#F0C7CA' },
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export const radius = { sm: 6, md: 10, lg: 14, pill: 999 };

export const type = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.text },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.text },
  heading: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: colors.text },
  body: { fontSize: 15, lineHeight: 21, color: colors.text },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text },
  caption: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  captionStrong: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.textMuted },
  // Small bold purple label used above numbers and for section eyebrows.
  eyebrow: { fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 0.4, color: colors.accent },
};

// One restrained shadow for raised surfaces (cards stay mostly flat; borders do the work).
export const shadow = {
  card: {
    shadowColor: '#3B2F6B',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
};

// Shared card surface so screens/components don't each re-declare it.
export const cardSurface = {
  backgroundColor: colors.card,
  borderRadius: radius.lg,
  borderWidth: 1,
  borderColor: colors.border,
};

// Largest touch/visual minimum for buttons and chips.
export const MIN_TOUCH = 44;
