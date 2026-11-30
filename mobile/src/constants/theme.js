// Design tokens. Neutral background, white cards, navy text, one restrained blue accent.
// Green = good/complete, amber = late/pending, red = missing/at risk.

export const colors = {
  background: '#F3F5F8',
  card: '#FFFFFF',
  border: '#DFE4EC',
  borderStrong: '#C5CDDA',
  text: '#0F1F3D',
  textMuted: '#44546A',
  textSubtle: '#5F6E84',
  accent: '#2457C5',
  accentPressed: '#1B449C',
  accentSoft: '#E8EEFB',
  onAccent: '#FFFFFF',
  track: '#E6EAF1',
};

// Foreground/background pairs for status tones (all pass 4.5:1 for text).
export const tones = {
  neutral: { fg: '#334155', bg: '#EDF0F5', border: '#D5DBE5' },
  info: { fg: '#1B449C', bg: '#E8EEFB', border: '#C9D7F5' },
  success: { fg: '#136C37', bg: '#E5F4EA', border: '#BFE3CB' },
  warning: { fg: '#8A4B05', bg: '#FDF1D6', border: '#F2D9A0' },
  danger: { fg: '#A5200F', bg: '#FCE9E6', border: '#F3C4BD' },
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
};

// Largest touch/visual minimum for buttons and chips.
export const MIN_TOUCH = 44;
