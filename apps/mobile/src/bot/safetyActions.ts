import * as Location from 'expo-location';
import { Linking, Platform, Share } from 'react-native';
import { EmergencyContactItem } from '../api/auth';
import {
  createTrip,
  triggerEmergency,
  updateTripStatus,
} from '../api/trips';
import { enqueue } from '../db/queue';
import { startTripTracking } from '../location/trackingService';
import { socketClient } from '../realtime/socketClient';
import type { MapLocationPoint, TripSummary } from '../store/tripStore';

export interface SafetyActionOutcome {
  ok: boolean;
  message: string;
  notificationId?: string;
}

function sanitizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '');
}

export async function resolveBestAvailableLocation(
  latestLocation: MapLocationPoint | null,
): Promise<MapLocationPoint | null> {
  if (latestLocation) {
    return latestLocation;
  }

  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      return null;
    }

    const lastKnown = await Location.getLastKnownPositionAsync();
    if (lastKnown) {
      return {
        lat: lastKnown.coords.latitude,
        lon: lastKnown.coords.longitude,
        speed: lastKnown.coords.speed,
        heading: lastKnown.coords.heading,
        timestamp: new Date(lastKnown.timestamp).toISOString(),
      };
    }

    const current = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      lat: current.coords.latitude,
      lon: current.coords.longitude,
      speed: current.coords.speed,
      heading: current.coords.heading,
      timestamp: new Date(current.timestamp).toISOString(),
    };
  } catch {
    return null;
  }
}

export function buildLocationShareText(
  location: MapLocationPoint | null,
  tripId?: string | null,
): string {
  const tripRef = tripId ? ` (Trip ${tripId.slice(0, 8)})` : '';
  if (!location) {
    return `NoctOwl Safety Check${tripRef}: I may need assistance. Live GPS coordinates are currently unavailable on my device.`;
  }

  const lat = location.lat.toFixed(6);
  const lon = location.lon.toFixed(6);
  const mapUrl = `https://maps.google.com/?q=${lat},${lon}`;
  return `NoctOwl Safety Check${tripRef}: My current GPS location is ${lat}, ${lon} (recorded ${location.timestamp}). Map: ${mapUrl}`;
}

export async function executeServerEmergencyAlert(
  tripId: string | null,
  location: MapLocationPoint | null,
  isOnline: boolean,
): Promise<SafetyActionOutcome> {
  if (!isOnline) {
    return {
      ok: false,
      message:
        'You are currently offline, so the NoctOwl server SOS alert could not be sent. Use "Open Dialer (112)" or "Prepare SMS" for offline cellular emergency help.',
    };
  }

  try {
    const res = await triggerEmergency(tripId ?? undefined, {
      source: 'noctowl_bot',
      ...(location
        ? {
            lat: location.lat,
            lon: location.lon,
            locationTimestamp: location.timestamp,
          }
        : {}),
    });

    return {
      ok: true,
      notificationId: res.notificationId,
      message: `NoctOwl SOS alert queued on the server (ID: ${res.notificationId.slice(0, 8)}, status: ${res.status}). Note: push delivery depends on saved contact tokens and server notification setup—call 112 directly if you are in immediate danger.`,
    };
  } catch {
    return {
      ok: false,
      message:
        'Could not reach the NoctOwl SOS server right now. Use "Open Dialer (112)" or prepare an offline SMS to your trusted contact.',
    };
  }
}

export async function openDialer(
  phone: string,
  label: string,
): Promise<SafetyActionOutcome> {
  const cleaned = sanitizePhone(phone);
  if (!cleaned) {
    return {
      ok: false,
      message: `Cannot open dialer: no valid phone number found for ${label}.`,
    };
  }

  const url = `tel:${cleaned}`;
  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      return {
        ok: false,
        message: `Phone dialer is unavailable on this device. Please dial ${cleaned} manually.`,
      };
    }
    await Linking.openURL(url);
    return {
      ok: true,
      message: `Opened your phone dialer for ${label} (${cleaned}). Tap Call in the dialer to place the call.`,
    };
  } catch {
    return {
      ok: false,
      message: `Could not open the phone dialer automatically. Please dial ${cleaned} directly.`,
    };
  }
}

export async function openOfflineSmsComposer(
  contact: Pick<EmergencyContactItem, 'name' | 'phone'>,
  location: MapLocationPoint | null,
  tripId?: string | null,
): Promise<SafetyActionOutcome> {
  const cleaned = sanitizePhone(contact.phone);
  if (!cleaned) {
    return {
      ok: false,
      message: `Cannot prepare SMS: ${contact.name} does not have a valid phone number.`,
    };
  }

  const body = buildLocationShareText(location, tripId);
  const separator = Platform.OS === 'ios' ? '&' : '?';
  const url = `sms:${cleaned}${separator}body=${encodeURIComponent(body)}`;

  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      return {
        ok: false,
        message: `SMS composer is unavailable on this device. Message to send to ${contact.name} (${cleaned}): "${body}"`,
      };
    }
    await Linking.openURL(url);
    return {
      ok: true,
      message: `Prepared an SMS to ${contact.name} (${cleaned}) with ${location ? 'your current GPS coordinates' : 'a safety check message'}. Review and tap Send in your messaging app.`,
    };
  } catch {
    return {
      ok: false,
      message: `Could not open your SMS app automatically. You can manually text ${contact.name} (${cleaned}).`,
    };
  }
}

export async function shareLocationWithDeviceSheet(
  location: MapLocationPoint | null,
  tripId?: string | null,
): Promise<SafetyActionOutcome> {
  const text = buildLocationShareText(location, tripId);
  try {
    const result = await Share.share({
      title: 'NoctOwl Safety Location',
      message: text,
    });

    if (result.action === Share.sharedAction) {
      return {
        ok: true,
        message: location
          ? `Share sheet completed with your coordinates (${location.lat.toFixed(5)}, ${location.lon.toFixed(5)}).`
          : 'Share sheet completed.',
      };
    }

    return {
      ok: false,
      message: 'Location sharing was cancelled before sending.',
    };
  } catch {
    return {
      ok: false,
      message: 'Could not open the device share sheet.',
    };
  }
}

export interface StartJourneyOutcome extends SafetyActionOutcome {
  trip?: TripSummary;
}

/**
 * Starts or activates a trip using existing NoctOwl trip APIs, socket room, and GPS tracking,
 * falling back to offline status queueing when a planned trip exists.
 */
export async function startJourneyFromBot(params: {
  activeTrip: TripSummary | null;
  trips: TripSummary[];
  location: MapLocationPoint | null;
  isOnline: boolean;
}): Promise<StartJourneyOutcome> {
  const { activeTrip, trips, location, isOnline } = params;

  if (activeTrip && activeTrip.status === 'ACTIVE') {
    return {
      ok: true,
      trip: activeTrip,
      message: `Trip "${activeTrip.title || 'Active Trip'}" is already active.`,
    };
  }

  const planned =
    (activeTrip?.status === 'PLANNED' ? activeTrip : null) ??
    trips.find((t) => t.status === 'PLANNED') ??
    null;

  if (planned) {
    try {
      const updated = await updateTripStatus(planned.id, 'ACTIVE');
      socketClient.joinTrip(updated.id);
      await startTripTracking(updated.id);
      return {
        ok: true,
        trip: updated,
        message: `Activated "${updated.title || 'Planned Trip'}" and started live safety tracking.`,
      };
    } catch {
      await enqueue('TRIP_STATUS', { tripId: planned.id, status: 'ACTIVE' });
      return {
        ok: false,
        trip: { ...planned, status: 'ACTIVE' },
        message:
          'Server is unreachable right now, so trip activation was queued offline for sync. Offline safety tools remain active.',
      };
    }
  }

  if (!isOnline) {
    return {
      ok: false,
      message:
        'Cannot create a new trip while offline. You can still share GPS coordinates, prepare an emergency SMS, or call 112.',
    };
  }

  try {
    const created = await createTrip({
      title: `Night Trip ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      ...(location ? { startLat: location.lat, startLon: location.lon } : {}),
    });
    const active = await updateTripStatus(created.id, 'ACTIVE');
    socketClient.joinTrip(active.id);
    await startTripTracking(active.id);
    return {
      ok: true,
      trip: active,
      message: `Started "${active.title || 'Night Trip'}" and enabled background safety tracking.`,
    };
  } catch {
    return {
      ok: false,
      message:
        'Could not start a new trip on the server right now. Check API connectivity or start from the Trips screen.',
    };
  }
}
