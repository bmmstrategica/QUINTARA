import { Tabs, useRouter } from 'expo-router';
import { View } from 'react-native';
import { brand } from '@quintara/design-tokens';
import { CityButton } from '@/components/city-picker';
import { useTheme } from '@/theme';

/** QÉRA in the middle of the tab bar: a champagne and green orb, as on the web. */
function Orb({ focused }: { focused: boolean }) {
  return (
    <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: brand.green, borderWidth: 2, borderColor: brand.champagne, alignItems: 'center', justifyContent: 'center', opacity: focused ? 1 : 0.9 }}>
      <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: brand.champagne }} />
    </View>
  );
}

/** Home, Explore, QÉRA, Club and You, as in the approved design. The concierge desk opens from You. */
export default function TabsLayout() {
  const { name, color, displayFont } = useTheme();
  const router = useRouter();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: color.bg },
        headerTitleStyle: { fontFamily: displayFont, color: color.ink },
        headerShadowVisible: false,
        tabBarStyle: { backgroundColor: color.bg, borderTopColor: color.line },
        // In the light look the chosen tab is Quintara green; in the dark look it is champagne.
        tabBarActiveTintColor: name === 'light' ? color.accent : brand.champagne,
        tabBarInactiveTintColor: color.muted,
        tabBarIconStyle: { display: 'none' },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', headerTitle: 'QUINTARA', headerRight: () => <CityButton /> }} />
      <Tabs.Screen name="experiences" options={{ title: 'Explore', headerTitle: 'Experiences', headerRight: () => <CityButton /> }} />
      <Tabs.Screen
        name="ask"
        options={{ title: 'QÉRA', tabBarIconStyle: { display: 'flex' }, tabBarIcon: ({ focused }) => <Orb focused={focused} />, tabBarAccessibilityLabel: 'QÉRA, the Quintara Intelligence' }}
        listeners={{ tabPress: (event) => { event.preventDefault(); router.push('/qera'); } }}
      />
      <Tabs.Screen name="members" options={{ title: 'Club', headerTitle: 'The Club', headerRight: () => <CityButton /> }} />
      <Tabs.Screen name="profile" options={{ title: 'You', headerTitle: 'You' }} />
      <Tabs.Screen name="concierge" options={{ href: null, title: 'Concierge' }} />
    </Tabs>
  );
}
