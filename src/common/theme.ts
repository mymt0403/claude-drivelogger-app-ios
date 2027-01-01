import { useColorScheme } from 'react-native';

const light = {
  background: '#ffffff',
  surface: '#eef1f6',
  text: '#1a1c20',
  muted: '#555b66',
  primary: '#1f5fbf',
  onPrimary: '#ffffff',
  recording: '#d9e6ff',
  error: '#b3261e',
};
const dark: typeof light = {
  background: '#121417',
  surface: '#1e2227',
  text: '#e4e6ea',
  muted: '#a9b0bb',
  primary: '#a9c7ff',
  onPrimary: '#0b2f66',
  recording: '#1f3354',
  error: '#ffb4ab',
};

export const useColors = () => (useColorScheme() === 'dark' ? dark : light);
