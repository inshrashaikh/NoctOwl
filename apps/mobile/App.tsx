import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { getProfile } from './src/api/users';
import { socketClient } from './src/realtime/socketClient';
import { ContactsScreen } from './src/screens/ContactsScreen';
import { GuardiansScreen } from './src/screens/GuardiansScreen';
import { LiveMapScreen } from './src/screens/LiveMapScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { NightIntelligenceMapScreen } from './src/screens/NightIntelligenceMapScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { RoleDashboardScreen } from './src/screens/RoleDashboardScreen';
import { SafetyBotScreen } from './src/screens/SafetyBotScreen';
import type { RoleModuleKey } from './src/theme/noctowlTheme';
import { TripDetailScreen } from './src/screens/TripDetailScreen';
import { TripListScreen } from './src/screens/TripListScreen';
import { useAuthStore } from './src/store/authStore';
import { startSyncScheduler } from './src/sync/syncScheduler';

export type RootStackParamList = {
  Login: undefined;
  Onboarding: undefined;
  TripList: undefined;
  TripDetail: { tripId: string };
  LiveMap: { tripId: string };
  Contacts: undefined;
  Guardians: undefined;
  SafetyBot: { tripId?: string } | undefined;
  NightIntelligenceMap:
    | { initialLat?: number; initialLon?: number; focusLayer?: string }
    | undefined;
  RoleDashboard: { moduleKey?: RoleModuleKey } | undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App(): React.JSX.Element {
  const accessToken = useAuthStore((state) => state.accessToken);
  const onboardingStatus = useAuthStore((state) => state.onboardingStatus);
  const hydrated = useAuthStore((state) => state.hydrated);
  const hydrateFromDb = useAuthStore((state) => state.hydrateFromDb);
  const setProfileMeta = useAuthStore((state) => state.setProfileMeta);

  useEffect(() => {
    void hydrateFromDb();
  }, [hydrateFromDb]);

  useEffect(() => {
    if (!accessToken) {
      socketClient.disconnect();
      return;
    }

    socketClient.connect(accessToken);
    const stopScheduler = startSyncScheduler();

    void getProfile()
      .then((profile) =>
        setProfileMeta({
          onboardingStatus: profile.onboardingStatus ?? 'NOT_STARTED',
          activeRoleCode: profile.activeRoleCode ?? null,
          roles: profile.roles ?? [],
          permissions: profile.permissions ?? [],
        }),
      )
      .catch(() => undefined);

    return () => {
      stopScheduler();
      socketClient.disconnect();
    };
  }, [accessToken, setProfileMeta]);

  if (!hydrated) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color="#38BDF8" />
        <StatusBar style="light" />
      </View>
    );
  }

  return (
    <NavigationContainer>
      <StatusBar style="light" />
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: '#0F172A' },
          headerTintColor: '#F8FAFC',
          contentStyle: { backgroundColor: '#0F172A' },
        }}
      >
        {accessToken ? (
          onboardingStatus !== 'COMPLETED' ? (
            <>
              <Stack.Screen
                name="Onboarding"
                component={OnboardingScreen}
                options={{ title: 'Safety Profile Setup' }}
              />
              <Stack.Screen
                name="TripList"
                component={TripListScreen}
                options={{ title: 'NoctOwl Trips' }}
              />
            </>
          ) : (
            <>
              <Stack.Screen
                name="TripList"
                component={TripListScreen}
                options={{ title: 'NoctOwl Trips' }}
              />
              <Stack.Screen
                name="Onboarding"
                component={OnboardingScreen}
                options={{ title: 'Safety Profile Setup' }}
              />
              <Stack.Screen
                name="Guardians"
                component={GuardiansScreen}
                options={{ title: 'Guardians & Escalation' }}
              />
              <Stack.Screen
                name="TripDetail"
                component={TripDetailScreen}
                options={{ title: 'Trip Protection' }}
              />
              <Stack.Screen
                name="LiveMap"
                component={LiveMapScreen}
                options={{ title: 'Live Map & Safe Zones' }}
              />
              <Stack.Screen
                name="Contacts"
                component={ContactsScreen}
                options={{ title: 'Emergency Contacts' }}
              />
              <Stack.Screen
                name="SafetyBot"
                component={SafetyBotScreen}
                options={{ title: 'NoctOwl Bot', headerShown: false }}
              />
              <Stack.Screen
                name="NightIntelligenceMap"
                component={NightIntelligenceMapScreen}
                options={{ title: 'Night Intelligence Map', headerShown: false }}
              />
              <Stack.Screen
                name="RoleDashboard"
                component={RoleDashboardScreen}
                options={{ title: 'Role Safety Workspace' }}
              />
            </>
          )
        ) : (
          <Stack.Screen
            name="Login"
            component={LoginScreen}
            options={{ headerShown: false }}
          />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
