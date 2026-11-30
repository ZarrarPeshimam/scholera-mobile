import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CourseProvider } from './src/hooks/CourseProvider';
import RootNavigator from './src/navigation/RootNavigator';

export default function App() {
  return (
    <SafeAreaProvider>
      <CourseProvider>
        <RootNavigator />
      </CourseProvider>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}
