import { useWindowDimensions } from 'react-native';

// True when the user's system font size is large enough that side-by-side layouts should stack.
export function useLargeText(threshold = 1.3) {
  const { fontScale } = useWindowDimensions();
  return fontScale >= threshold;
}
