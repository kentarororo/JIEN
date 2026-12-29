import { RouteBoundary } from '@/components/app-error-boundary';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';

import { typography, useJienTheme } from '@/theme';

export default function TabLayout() {
  const { colors } = useJienTheme();
  return (
    <Tabs
      screenLayout={({ children, route, navigation }) => (
        <RouteBoundary colors={colors} path={'/' + route.name} focused={navigation.isFocused()}>
          {children}
        </RouteBoundary>
      )}
      detachInactiveScreens
      tabBar={() => null}
      screenOptions={{
        headerShown: false,
        freezeOnBlur: true,
        lazy: true,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: typography.caption.fontSize, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="today"
        options={{ title: 'Today', tabBarIcon: ({ color, size }) => <Ionicons name="today-outline" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="train"
        options={{ title: 'Train', tabBarIcon: ({ color, size }) => <Ionicons name="barbell-outline" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="food"
        options={{ title: 'Food', tabBarIcon: ({ color, size }) => <Ionicons name="restaurant-outline" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="wellness"
        options={{ title: 'Wellness', tabBarIcon: ({ color, size }) => <Ionicons name="heart-outline" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: 'Settings', tabBarIcon: ({ color, size }) => <Ionicons name="settings-outline" color={color} size={size} /> }}
      />
    </Tabs>
  );
}
