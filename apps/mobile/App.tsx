import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getProfile } from './src/api/users';
import { EmergencyConfirmationOverlay } from './src/components/safety/EmergencyConfirmationOverlay';
import { socketClient } from './src/realtime/socketClient';
import { accidentDetectorService } from './src/sensors/accidentDetector';
import { ContactsScreen } from './src/screens/ContactsScreen';
import { DriverSafetyScreen } from './src/screens/DriverSafetyScreen';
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
import { useEmergencyStore } from './src/store/emergencyStore';
import { useMapSettingsStore } from './src/store/mapSettingsStore';
import { startSyncScheduler } from './src/sync/syncScheduler';
import { LIGHT_UI_THEME } from './src/theme/noctowlTheme';

export type RootStackParamList = {
  Login: undefined;
  Onboarding: undefined;
  TripList: undefined;
  TripDetail: { tripId: string; initialDestinationQuery?: string };
  LiveMap: { tripId: string };
  Contacts: undefined;
  Guardians: undefined;
  SafetyBot: { tripId?: string } | undefined;
  NightIntelligenceMap:
    | { initialLat?: number; initialLon?: number; focusLayer?: string }
    | undefined;
  RoleDashboard: { moduleKey?: RoleModuleKey } | undefined;
  DriverSafety: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App(): React.JSX.Element {
  const accessToken = useAuthStore((state) => state.accessToken);
  const onboardingStatus = useAuthStore((state) => state.onboardingStatus);
  const hydrated = useAuthStore((state) => state.hydrated);
  const hydrateFromDb = useAuthStore((state) => state.hydrateFromDb);
  const hydrateMapSettings = useMapSettingsStore(
    (state) => state.hydrateMapSettings,
  );
  const mapTheme = useMapSettingsStore((state) => state.mapTheme);
  const setProfileMeta = useAuthStore((state) => state.setProfileMeta);

  useEffect(() => {
    void hydrateFromDb();
    void hydrateMapSettings();
  }, [hydrateFromDb, hydrateMapSettings]);

  useEffect(() => {
    if (!accessToken) {
      accidentDetectorService.stop();
      socketClient.disconnect();
      return;
    }

    socketClient.connect(accessToken);
    const stopScheduler = startSyncScheduler();
    void useEmergencyStore.getState().loadDriverProfile();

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
      accidentDetectorService.stop();
      socketClient.disconnect();
    };
  }, [accessToken, setProfileMeta]);

  if (!hydrated) {
    return (
      <SafeAreaProvider>
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={LIGHT_UI_THEME.accentPrimary} />
          <StatusBar style="dark" />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <StatusBar style="dark" />
        <Stack.Navigator
          initialRouteName={
            accessToken
              ? onboardingStatus !== 'COMPLETED'
                ? 'Onboarding'
                : 'TripList'
              : 'Login'
          }
          screenOptions={{
            headerStyle: { backgroundColor: LIGHT_UI_THEME.bgSurface },
            headerTintColor: LIGHT_UI_THEME.textPrimary,
            headerShadowVisible: true,
            contentStyle: { backgroundColor: LIGHT_UI_THEME.bgCanvas },
          }}
        >
          {accessToken ? (
            <>
              {onboardingStatus !== 'COMPLETED' ? (
                <>
                  <Stack.Screen
                    name="Onboarding"
                    component={OnboardingScreen}
                    options={{ title: 'Safety Profile Setup' }}
                  />
                  <Stack.Screen
                    name="TripList"
                    component={TripListScreen}
                    options={{ title: 'NoctOwl', headerShown: false }}
                  />
                </>
              ) : (
                <>
                  <Stack.Screen
                    name="TripList"
                    component={TripListScreen}
                    options={{ title: 'NoctOwl', headerShown: false }}
                  />
                  <Stack.Screen
                    name="Onboarding"
                    component={OnboardingScreen}
                    options={{ title: 'Safety Profile Setup' }}
                  />
                </>
              )}
              <Stack.Screen
                name="Guardians"
                component={GuardiansScreen}
                options={{ title: 'Guardians & Escalation' }}
              />
              <Stack.Screen
                name="TripDetail"
                component={TripDetailScreen}
                options={{ title: 'New Trip & Route Preview' }}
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
              <Stack.Screen
                name="DriverSafety"
                component={DriverSafetyScreen}
                options={{ title: 'Driver Safety Mode' }}
              />
            </>
          ) : (
            <Stack.Screen
              name="Login"
              component={LoginScreen}
              options={{ headerShown: false }}
            />
          )}
        </Stack.Navigator>
      </NavigationContainer>
      <EmergencyConfirmationOverlay />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.bgCanvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
