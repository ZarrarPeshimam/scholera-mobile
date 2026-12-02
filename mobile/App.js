import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AssistantChatProvider } from './src/hooks/AssistantChatProvider';
import { CourseProvider } from './src/hooks/CourseProvider';
import RootNavigator from './src/navigation/RootNavigator';

export default function App() {
  return (
    <SafeAreaProvider>
      <CourseProvider>
        <AssistantChatProvider>
          <RootNavigator />
        </AssistantChatProvider>
      </CourseProvider>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}
