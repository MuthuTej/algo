import React from 'react';
import { Text } from 'react-native';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import DashboardScreen from '../screens/DashboardScreen';
import StrategyScreen from '../screens/StrategyScreen';
import PositionScreen from '../screens/PositionScreen';
import TradesScreen from '../screens/TradesScreen';
import LogsScreen from '../screens/LogsScreen';
import SettingsScreen from '../screens/SettingsScreen';
import { colors } from '../theme';

const Tab = createBottomTabNavigator();

const ICONS: Record<string, string> = {
  Dashboard: '◉',
  Strategy: '⚡',
  Position: '▣',
  Trades: '⇄',
  Logs: '≡',
  Settings: '⚙',
};

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.surface,
    border: colors.border,
    text: colors.text,
    primary: colors.blue,
  },
};

/** Bottom-tab navigation across the six spec screens. */
export default function RootNavigator() {
  return (
    <NavigationContainer theme={theme}>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerStyle: { backgroundColor: colors.surface },
          headerTitleStyle: { color: colors.text, fontWeight: '800' },
          headerTitle: `Algo Engine — ${route.name}`,
          tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
          tabBarActiveTintColor: colors.blue,
          tabBarInactiveTintColor: colors.textDim,
          tabBarIcon: ({ color }) => (
            <Text style={{ color, fontSize: 16 }}>{ICONS[route.name] ?? '•'}</Text>
          ),
        })}
      >
        <Tab.Screen name="Dashboard" component={DashboardScreen} />
        <Tab.Screen name="Strategy" component={StrategyScreen} />
        <Tab.Screen name="Position" component={PositionScreen} />
        <Tab.Screen name="Trades" component={TradesScreen} />
        <Tab.Screen name="Logs" component={LogsScreen} />
        <Tab.Screen name="Settings" component={SettingsScreen} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}
