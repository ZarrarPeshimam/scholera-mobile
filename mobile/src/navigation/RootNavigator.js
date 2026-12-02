import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import TabIcon from '../components/TabIcon';
import { colors } from '../constants/theme';
import AskClassScreen from '../screens/AskClassScreen';
import GradebookScreen from '../screens/GradebookScreen';
import OverviewScreen from '../screens/OverviewScreen';
import StudentDetailScreen from '../screens/StudentDetailScreen';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.accent,
    background: colors.background,
    card: colors.card,
    text: colors.text,
    border: colors.border,
    notification: colors.accent,
  },
};

function Tabs() {
  return (
    <Tab.Navigator
      initialRouteName="Overview"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarItemStyle: { paddingVertical: 2 },
      }}
    >
      <Tab.Screen
        name="Overview"
        component={OverviewScreen}
        options={{ tabBarIcon: ({ color }) => <TabIcon name="overview" color={color} /> }}
      />
      <Tab.Screen
        name="Gradebook"
        component={GradebookScreen}
        options={{ tabBarIcon: ({ color }) => <TabIcon name="gradebook" color={color} /> }}
      />
      <Tab.Screen
        name="AskClass"
        component={AskClassScreen}
        options={{ title: 'Ask Class', tabBarIcon: ({ color }) => <TabIcon name="ask" color={color} /> }}
      />
    </Tab.Navigator>
  );
}

export default function RootNavigator() {
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.accent,
          headerTitleStyle: { color: colors.text, fontWeight: '700' },
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="StudentDetail" component={StudentDetailScreen} options={{ title: 'Student details' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
