import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import { useData } from '@/ui/DataProvider';
import { useTheme } from '@/ui/theme';

export default function TabsLayout() {
  const t = useTheme();
  const { features } = useData();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.text,
        tabBarInactiveTintColor: t.textFaint,
        tabBarStyle: { backgroundColor: t.bg, borderTopColor: t.border },
        sceneStyle: { backgroundColor: t.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Verlauf',
          tabBarIcon: ({ color, size }) => <Ionicons name="list-outline" color={color as string} size={size} />,
        }}
      />
      <Tabs.Screen
        name="insights"
        options={{
          title: 'Auswertungen',
          // In den Einstellungen ausblendbar
          href: features.insights ? undefined : null,
          tabBarIcon: ({ color, size }) => <Ionicons name="pie-chart-outline" color={color as string} size={size} />,
        }}
      />
      <Tabs.Screen
        name="budget"
        options={{
          title: 'Budget',
          href: features.budget ? undefined : null,
          tabBarIcon: ({ color, size }) => <Ionicons name="calculator-outline" color={color as string} size={size} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Einstellungen',
          tabBarIcon: ({ color, size }) => <Ionicons name="settings-outline" color={color as string} size={size} />,
        }}
      />
    </Tabs>
  );
}
