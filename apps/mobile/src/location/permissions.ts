import * as Location from 'expo-location';
import { PermissionsAndroid, Platform } from 'react-native';

export interface PermissionResult {
  foregroundGranted: boolean;
  backgroundGranted: boolean;
  notificationsGranted?: boolean;
}

export async function requestLocationPermissions(): Promise<PermissionResult> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') {
    return {
      foregroundGranted: false,
      backgroundGranted: false,
      notificationsGranted: false,
    };
  }

  let notificationsGranted = true;
  if (
    Platform.OS === 'android' &&
    typeof Platform.Version === 'number' &&
    Platform.Version >= 33 &&
    PermissionsAndroid?.PERMISSIONS?.POST_NOTIFICATIONS
  ) {
    try {
      const notifStatus = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      notificationsGranted =
        notifStatus === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      notificationsGranted = false;
    }
  }

  const bg = await Location.requestBackgroundPermissionsAsync();
  return {
    foregroundGranted: true,
    backgroundGranted: bg.status === 'granted',
    notificationsGranted,
  };
}
