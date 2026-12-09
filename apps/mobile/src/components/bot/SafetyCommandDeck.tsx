import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { RiskIntelligenceResult } from '../../bot/riskIntelligence';
import type { MapLocationPoint, TripSummary } from '../../store/tripStore';
import { BOT_THEME } from './botTheme';

interface JourneyStatusSectionProps {
  activeTrip: TripSummary | null;
  latestLocation: MapLocationPoint | null;
  isOnline: boolean;
  silentGuardianEnabled: boolean;
  checkInIntervalMinutes: number;
  contactsCount: number;
  pendingCheckIn: boolean;
  onOpenTripAction: () => void;
}

/**
 * Live safety and journey telemetry panel inside the expandable Tools sheet.
 */
export function JourneyStatusSection({
  activeTrip,
  latestLocation,
  isOnline,
  silentGuardianEnabled,
  checkInIntervalMinutes,
  contactsCount,
  pendingCheckIn,
  onOpenTripAction,
}: JourneyStatusSectionProps): React.JSX.Element {
  const isTripActive = activeTrip?.status === 'ACTIVE';
  const hasPlannedTrip = activeTrip?.status === 'PLANNED';

  const journeyValue = isTripActive
    ? activeTrip.title || 'Night Ride'
    : hasPlannedTrip
      ? 'Planned Trip'
      : 'Standby';

  const gpsText = latestLocation
    ? typeof latestLocation.accuracy === 'number'
      ? `GPS ±${Math.round(latestLocation.accuracy)}m`
      : 'GPS Fix Ready'
    : 'GPS Standby';

  const guardianText = pendingCheckIn
    ? 'CHECK-IN DUE'
    : silentGuardianEnabled
      ? `Armed • ${checkInIntervalMinutes}m`
      : 'Guardian Off';

  return (
    <View style={styles.statusContainer}>
      <View style={styles.statusHeaderRow}>
        <Pressable
          onPress={onOpenTripAction}
          style={styles.statusTitleWrap}
          accessibilityRole="button"
        >
          <View
            style={[
              styles.liveDot,
              {
                backgroundColor: isTripActive
                  ? BOT_THEME.emerald
                  : hasPlannedTrip
                    ? BOT_THEME.amber
                    : BOT_THEME.cyan,
              },
            ]}
          />
          <Text style={styles.statusLabel}>LIVE SAFETY TELEMETRY</Text>
          <Text style={styles.statusTripTag} numberOfLines={1}>
            • {journeyValue}
          </Text>
        </Pressable>
      </View>

      <View style={styles.telemetryGrid}>
        <View style={styles.telemetryCell}>
          <Text style={styles.cellLabel}>POSITION</Text>
          <Text
            style={[
              styles.cellValue,
              latestLocation ? styles.cellValueCyan : styles.cellValueMuted,
            ]}
            numberOfLines={1}
          >
            {gpsText}
          </Text>
        </View>

        <View style={styles.cellDivider} />

        <View style={styles.telemetryCell}>
          <Text style={styles.cellLabel}>GUARDIAN</Text>
          <Text
            style={[
              styles.cellValue,
              pendingCheckIn
                ? styles.cellValueAmber
                : silentGuardianEnabled
                  ? styles.cellValueGreen
                  : styles.cellValueMuted,
            ]}
            numberOfLines={1}
          >
            {guardianText}
          </Text>
        </View>

        <View style={styles.cellDivider} />

        <View style={styles.telemetryCell}>
          <Text style={styles.cellLabel}>NETWORK</Text>
          <Text
            style={[
              styles.cellValue,
              isOnline ? styles.cellValueGreen : styles.cellValueAmber,
            ]}
            numberOfLines={1}
          >
            {isOnline ? 'Online' : 'Offline'} • {contactsCount} SOS
          </Text>
        </View>
      </View>
    </View>
  );
}

interface SafetyCommandDeckProps {
  hasActiveTrip: boolean;
  silentGuardianEnabled: boolean;
  checkInIntervalMinutes: number;
  pendingCheckIn: boolean;
  isOnline: boolean;
  latestLocation: MapLocationPoint | null;
  latestRisk: RiskIntelligenceResult | null;
  isCheckingRisk: boolean;
  hasActiveSosNotification: boolean;
  twinLearningEnabled: boolean;
  onJourneyGuardian: () => void;
  onToggleSilentGuardian: () => void;
  onCheckInSafe: () => void;
  onEscapePlanner: () => void;
  onTriggerSos: () => void;
  onAckSos: () => void;
  onScanRisk: () => void;
  onExplainRisk: () => void;
  onPlanJourney: () => void;
  onInspectTwin: () => void;
  onRunSimulation: () => void;
  onOpenNightMap?: () => void;
}

function ShieldIcon({ color }: { color: string }): React.JSX.Element {
  return (
    <View style={[styles.iconBox, { borderColor: `${color}66` }]}>
      <View
        style={[
          styles.iconShieldBody,
          { borderColor: color, backgroundColor: `${color}22` },
        ]}
      >
        <View style={[styles.iconCoreDot, { backgroundColor: color }]} />
      </View>
    </View>
  );
}

function PulseIcon({ color }: { color: string }): React.JSX.Element {
  return (
    <View style={[styles.iconBox, { borderColor: `${color}66` }]}>
      <View style={[styles.iconPulseOuter, { borderColor: color }]}>
        <View style={[styles.iconPulseInner, { backgroundColor: color }]} />
      </View>
    </View>
  );
}

function CompassIcon({ color }: { color: string }): React.JSX.Element {
  return (
    <View style={[styles.iconBox, { borderColor: `${color}66` }]}>
      <View style={[styles.iconCrossH, { backgroundColor: color }]} />
      <View style={[styles.iconCrossV, { backgroundColor: color }]} />
      <View style={[styles.iconPulseInner, { backgroundColor: color }]} />
    </View>
  );
}

function BeaconIcon({ color }: { color: string }): React.JSX.Element {
  return (
    <View style={[styles.iconBox, { borderColor: `${color}77` }]}>
      <View style={[styles.iconBeaconBar, { backgroundColor: color }]} />
      <View style={[styles.iconBeaconDot, { backgroundColor: color }]} />
    </View>
  );
}

function deriveRiskVisual(
  latestRisk: RiskIntelligenceResult | null,
  isOnline: boolean,
): {
  statusLabel: string;
  confidenceLabel: string;
  accentColor: string;
  detailText: string;
  coverageLabel: string | null;
  epistemicText: string;
  freshnessText: string | null;
} {
  if (!isOnline && (!latestRisk || !latestRisk.ok)) {
    return {
      statusLabel: 'OFFLINE',
      confidenceLabel: 'LOCAL ONLY',
      accentColor: BOT_THEME.amber,
      detailText:
        'Offline mode active. Risk scores require verified City Risk Engine sync and are never fabricated.',
      coverageLabel: 'OFFLINE CACHE',
      epistemicText:
        'Missing risk data does not mean safe or dangerous.',
      freshnessText: null,
    };
  }

  if (!latestRisk) {
    return {
      statusLabel: 'READY TO SCAN',
      confidenceLabel: 'VERIFIED ONLY',
      accentColor: BOT_THEME.indigo,
      detailText:
        'Tap Check to inspect City Risk Engine evidence, spatial coverage, and unknowns.',
      coverageLabel: null,
      epistemicText:
        'Missing or sparse data does not mean an area is safe or dangerous.',
      freshnessText: null,
    };
  }

  if (!latestRisk.ok) {
    return {
      statusLabel:
        latestRisk.reason === 'offline' ? 'OFFLINE' : 'ENGINE UNAVAILABLE',
      confidenceLabel: 'NO FABRICATION',
      accentColor: BOT_THEME.amber,
      detailText: latestRisk.message,
      coverageLabel: 'UNAVAILABLE',
      epistemicText: latestRisk.epistemicNotice,
      freshnessText: null,
    };
  }

  const timeLabel = new Date(latestRisk.freshnessIso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const isInsufficient = latestRisk.status === 'INSUFFICIENT_DATA';
  return {
    statusLabel: latestRisk.status.replace(/_/g, ' '),
    confidenceLabel: `CONFIDENCE: ${latestRisk.confidenceLabel}`,
    accentColor: isInsufficient ? BOT_THEME.violet : BOT_THEME.cyan,
    detailText: latestRisk.summaryText,
    coverageLabel: latestRisk.dataCoverageLabel,
    epistemicText: latestRisk.epistemicNotice,
    freshnessText: timeLabel ? `Updated ${timeLabel}` : null,
  };
}

/**
 * Interactive 2x2 Command Deck (Journey Guardian, Silent Guardian, Escape Planner,
 * Emergency SOS), Evidence-Aware Risk Intelligence panel, and Co-Pilot triggers.
 */
export function SafetyCommandDeck({
  hasActiveTrip,
  silentGuardianEnabled,
  checkInIntervalMinutes,
  pendingCheckIn,
  isOnline,
  latestLocation,
  latestRisk,
  isCheckingRisk,
  hasActiveSosNotification,
  twinLearningEnabled,
  onJourneyGuardian,
  onToggleSilentGuardian,
  onCheckInSafe,
  onEscapePlanner,
  onTriggerSos,
  onAckSos,
  onScanRisk,
  onExplainRisk,
  onPlanJourney,
  onInspectTwin,
  onRunSimulation,
  onOpenNightMap,
}: SafetyCommandDeckProps): React.JSX.Element {
  const riskView = deriveRiskVisual(latestRisk, isOnline);

  return (
    <View style={styles.deckWrapper}>
      {/* Row 1: Journey Guardian + Silent Guardian */}
      <View style={styles.cardRow}>
        <Pressable
          style={({ pressed }) => [
            styles.commandCard,
            styles.cardJourney,
            pressed ? styles.cardPressed : null,
          ]}
          onPress={onJourneyGuardian}
          accessibilityRole="button"
          accessibilityLabel="Journey Guardian"
        >
          <View
            style={[styles.cardAccentBar, { backgroundColor: BOT_THEME.sky }]}
          />
          <View style={styles.cardTopRow}>
            <ShieldIcon color={BOT_THEME.sky} />
            <View style={[styles.cardBadge, styles.badgeCyan]}>
              <Text style={styles.badgeTextCyan}>
                {hasActiveTrip ? 'MONITORING' : 'START RIDE'}
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Journey Guardian</Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            {hasActiveTrip
              ? 'Live route, ETA & alerts'
              : 'Start guarded night ride'}
          </Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.commandCard,
            pendingCheckIn
              ? styles.cardAmber
              : silentGuardianEnabled
                ? styles.cardEmerald
                : styles.cardViolet,
            pressed ? styles.cardPressed : null,
          ]}
          onPress={pendingCheckIn ? onCheckInSafe : onToggleSilentGuardian}
          accessibilityRole="button"
          accessibilityLabel={
            pendingCheckIn
              ? 'Confirm Silent Guardian check-in safe'
              : 'Toggle Silent Guardian'
          }
        >
          <View
            style={[
              styles.cardAccentBar,
              {
                backgroundColor: pendingCheckIn
                  ? BOT_THEME.amber
                  : silentGuardianEnabled
                    ? BOT_THEME.emerald
                    : BOT_THEME.indigo,
              },
            ]}
          />
          <View style={styles.cardTopRow}>
            <PulseIcon
              color={
                pendingCheckIn
                  ? BOT_THEME.amber
                  : silentGuardianEnabled
                    ? BOT_THEME.emerald
                    : BOT_THEME.indigo
              }
            />
            <View
              style={[
                styles.cardBadge,
                pendingCheckIn
                  ? styles.badgeAmber
                  : silentGuardianEnabled
                    ? styles.badgeEmerald
                    : styles.badgeViolet,
              ]}
            >
              <Text
                style={
                  pendingCheckIn
                    ? styles.badgeTextAmber
                    : silentGuardianEnabled
                      ? styles.badgeTextEmerald
                      : styles.badgeTextViolet
                }
              >
                {pendingCheckIn
                  ? 'CHECK IN'
                  : silentGuardianEnabled
                    ? `ARMED ${checkInIntervalMinutes}M`
                    : 'STANDBY'}
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Silent Guardian</Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            {pendingCheckIn
              ? 'Tap now to mark safe'
              : silentGuardianEnabled
                ? 'Active timer • Tap to pause'
                : 'Auto wellness check-ins'}
          </Text>
        </Pressable>
      </View>

      {/* Row 2: Escape Planner + Emergency SOS */}
      <View style={styles.cardRow}>
        <Pressable
          style={({ pressed }) => [
            styles.commandCard,
            styles.cardAmber,
            pressed ? styles.cardPressed : null,
          ]}
          onPress={onEscapePlanner}
          accessibilityRole="button"
          accessibilityLabel="Escape Planner"
        >
          <View
            style={[styles.cardAccentBar, { backgroundColor: BOT_THEME.amber }]}
          />
          <View style={styles.cardTopRow}>
            <CompassIcon color={BOT_THEME.amber} />
            <View style={[styles.cardBadge, styles.badgeAmber]}>
              <Text style={styles.badgeTextAmber}>SAFE STOPS</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Escape Planner</Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            Police, hospitals & 24/7
          </Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.commandCard,
            styles.cardDanger,
            pressed ? styles.cardPressed : null,
          ]}
          onPress={hasActiveSosNotification ? onAckSos : onTriggerSos}
          accessibilityRole="button"
          accessibilityLabel={
            hasActiveSosNotification
              ? 'Acknowledge active SOS notification'
              : 'Emergency SOS confirmation'
          }
        >
          <View
            style={[
              styles.cardAccentBar,
              { backgroundColor: BOT_THEME.crimson },
            ]}
          />
          <View style={styles.cardTopRow}>
            <BeaconIcon color={BOT_THEME.crimson} />
            <View style={[styles.cardBadge, styles.badgeDanger]}>
              <Text style={styles.badgeTextDanger}>
                {hasActiveSosNotification ? 'ACK SOS' : 'CONFIRM FIRST'}
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Emergency SOS</Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            {hasActiveSosNotification
              ? 'Acknowledge active alert'
              : 'Confirm alert & 112 dialer'}
          </Text>
        </Pressable>
      </View>

      {/* Dedicated Explainable Risk Intelligence Bar */}
      <View style={styles.riskCard}>
        <View style={styles.riskHeaderRow}>
          <Pressable
            onPress={onExplainRisk}
            style={styles.riskBadgesGroup}
            accessibilityRole="button"
          >
            <View
              style={[
                styles.riskDot,
                { backgroundColor: riskView.accentColor },
              ]}
            />
            <Text style={styles.riskHeading}>RISK INTELLIGENCE</Text>
            <View
              style={[
                styles.riskPill,
                {
                  borderColor: `${riskView.accentColor}66`,
                  backgroundColor: `${riskView.accentColor}1C`,
                },
              ]}
            >
              <Text
                style={[styles.riskPillText, { color: riskView.accentColor }]}
                numberOfLines={1}
              >
                {riskView.statusLabel}
              </Text>
            </View>
            <View style={styles.confidencePill}>
              <Text style={styles.confidenceText} numberOfLines={1}>
                {riskView.confidenceLabel}
              </Text>
            </View>
          </Pressable>

          <Pressable
            onPress={onScanRisk}
            disabled={isCheckingRisk}
            style={styles.scanBtn}
            accessibilityRole="button"
            accessibilityLabel="Scan area risk intelligence"
          >
            {isCheckingRisk ? (
              <ActivityIndicator size="small" color={BOT_THEME.cyan} />
            ) : (
              <Text style={styles.scanBtnText}>
                {latestLocation ? 'Scan' : 'Check'}
              </Text>
            )}
          </Pressable>
        </View>

        <Pressable onPress={onExplainRisk}>
          <Text style={styles.riskSummary} numberOfLines={3}>
            {riskView.detailText}
            {riskView.freshnessText ? ` (${riskView.freshnessText})` : ''}
          </Text>
          <View style={styles.riskFooterRow}>
            {riskView.coverageLabel ? (
              <Text style={styles.riskCoverageText}>
                Coverage: {riskView.coverageLabel}
              </Text>
            ) : null}
            <Text style={styles.riskEpistemicText} numberOfLines={1}>
              {riskView.epistemicText}
            </Text>
          </View>
        </Pressable>
      </View>

      {/* Co-Pilot Shortcuts: Journey Planner, Personal Safety Twin, What-If Simulator */}
      <View style={styles.copilotRow}>
        <Pressable
          style={({ pressed }) => [
            styles.copilotChip,
            pressed ? styles.cardPressed : null,
          ]}
          onPress={onPlanJourney}
          accessibilityRole="button"
        >
          <Text style={styles.copilotEyebrow}>PLANNER</Text>
          <Text style={styles.copilotTitle}>Journey Plan</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.copilotChip,
            pressed ? styles.cardPressed : null,
          ]}
          onPress={onInspectTwin}
          accessibilityRole="button"
        >
          <Text style={styles.copilotEyebrow}>
            {twinLearningEnabled ? 'TWIN ON' : 'TWIN PAUSED'}
          </Text>
          <Text style={styles.copilotTitle}>Safety Twin</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.copilotChip,
            styles.copilotChipSim,
            pressed ? styles.cardPressed : null,
          ]}
          onPress={onRunSimulation}
          accessibilityRole="button"
        >
          <Text style={[styles.copilotEyebrow, { color: '#FCD34D' }]}>
            DRY RUN
          </Text>
          <Text style={styles.copilotTitle}>What-If Drill</Text>
        </Pressable>

        {onOpenNightMap ? (
          <Pressable
            style={({ pressed }) => [
              styles.copilotChip,
              pressed ? styles.cardPressed : null,
            ]}
            onPress={onOpenNightMap}
            accessibilityRole="button"
          >
            <Text style={[styles.copilotEyebrow, { color: '#22D3EE' }]}>
              LIVE MAP
            </Text>
            <Text style={styles.copilotTitle}>Night Map</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  statusContainer: {
    marginHorizontal: 12,
    marginBottom: 8,
    borderRadius: 14,
    backgroundColor: BOT_THEME.bgCard,
    borderWidth: 1,
    borderColor: BOT_THEME.borderSubtle,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  statusHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 7,
    gap: 8,
  },
  statusTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusLabel: {
    color: BOT_THEME.textMuted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  statusTripTag: {
    color: BOT_THEME.textPrimary,
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
  },
  deckToggleChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: BOT_THEME.bgCardElevated,
    borderWidth: 1,
    borderColor: BOT_THEME.borderBlue,
  },
  deckToggleText: {
    color: BOT_THEME.sky,
    fontSize: 10,
    fontWeight: '800',
  },
  telemetryGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BOT_THEME.bgDeep,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
  },
  telemetryCell: {
    flex: 1,
    paddingHorizontal: 4,
  },
  cellDivider: {
    width: 1,
    height: 22,
    backgroundColor: BOT_THEME.borderSubtle,
  },
  cellLabel: {
    color: BOT_THEME.textMuted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  cellValue: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 1,
  },
  cellValueCyan: {
    color: BOT_THEME.cyan,
  },
  cellValueGreen: {
    color: '#6EE7B7',
  },
  cellValueAmber: {
    color: '#FCD34D',
  },
  cellValueMuted: {
    color: BOT_THEME.textSecondary,
  },
  deckWrapper: {
    marginHorizontal: 12,
    marginBottom: 8,
    gap: 8,
  },
  cardRow: {
    flexDirection: 'row',
    gap: 8,
  },
  commandCard: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: BOT_THEME.bgCard,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
    overflow: 'hidden',
  },
  cardPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.985 }],
  },
  cardAccentBar: {
    position: 'absolute',
    top: 0,
    left: 12,
    right: 12,
    height: 2,
    opacity: 0.85,
  },
  cardJourney: {
    borderColor: BOT_THEME.borderCyan,
    backgroundColor: '#0A1A38',
  },
  cardViolet: {
    borderColor: BOT_THEME.borderViolet,
    backgroundColor: '#101738',
  },
  cardEmerald: {
    borderColor: BOT_THEME.borderEmerald,
    backgroundColor: '#082424',
  },
  cardAmber: {
    borderColor: BOT_THEME.borderAmber,
    backgroundColor: '#1C1612',
  },
  cardDanger: {
    borderColor: BOT_THEME.borderDanger,
    backgroundColor: '#24101A',
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 6,
  },
  iconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1,
    backgroundColor: 'rgba(4, 8, 20, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconShieldBody: {
    width: 12,
    height: 14,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCoreDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  iconPulseOuter: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPulseInner: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  iconCrossH: {
    position: 'absolute',
    width: 13,
    height: 1.5,
    borderRadius: 1,
  },
  iconCrossV: {
    position: 'absolute',
    width: 1.5,
    height: 13,
    borderRadius: 1,
  },
  iconBeaconBar: {
    width: 2.5,
    height: 8,
    borderRadius: 1.5,
    marginBottom: 2,
  },
  iconBeaconDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  cardBadge: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
  },
  badgeCyan: {
    borderColor: BOT_THEME.borderCyan,
    backgroundColor: 'rgba(34, 211, 238, 0.12)',
  },
  badgeTextCyan: {
    color: BOT_THEME.cyan,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  badgeViolet: {
    borderColor: BOT_THEME.borderViolet,
    backgroundColor: 'rgba(129, 140, 248, 0.14)',
  },
  badgeTextViolet: {
    color: '#A5B4FC',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  badgeEmerald: {
    borderColor: BOT_THEME.borderEmerald,
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
  },
  badgeTextEmerald: {
    color: '#6EE7B7',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  badgeAmber: {
    borderColor: BOT_THEME.borderAmber,
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
  },
  badgeTextAmber: {
    color: '#FCD34D',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  badgeDanger: {
    borderColor: BOT_THEME.borderDanger,
    backgroundColor: 'rgba(239, 68, 68, 0.18)',
  },
  badgeTextDanger: {
    color: '#FCA5A5',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  cardTitle: {
    color: BOT_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '800',
  },
  cardSub: {
    color: BOT_THEME.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  riskCard: {
    borderRadius: 14,
    backgroundColor: '#0A132B',
    borderWidth: 1,
    borderColor: BOT_THEME.borderViolet,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  riskHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
  },
  riskBadgesGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  riskDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  riskHeading: {
    color: BOT_THEME.textPrimary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  riskPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  riskPillText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  confidencePill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: BOT_THEME.borderSubtle,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  confidenceText: {
    color: BOT_THEME.textSecondary,
    fontSize: 9,
    fontWeight: '700',
  },
  scanBtn: {
    minWidth: 52,
    minHeight: 28,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: BOT_THEME.borderCyan,
    backgroundColor: 'rgba(34, 211, 238, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  scanBtnText: {
    color: BOT_THEME.cyan,
    fontSize: 11,
    fontWeight: '800',
  },
  riskSummary: {
    color: BOT_THEME.textSecondary,
    fontSize: 11,
    lineHeight: 15,
  },
  riskFooterRow: {
    marginTop: 5,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: BOT_THEME.borderSubtle,
    gap: 2,
  },
  riskCoverageText: {
    color: BOT_THEME.cyan,
    fontSize: 10,
    fontWeight: '700',
  },
  riskEpistemicText: {
    color: BOT_THEME.textMuted,
    fontSize: 10,
    fontStyle: 'italic',
  },
  copilotRow: {
    flexDirection: 'row',
    gap: 8,
  },
  copilotChip: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BOT_THEME.borderBlue,
    backgroundColor: BOT_THEME.bgCard,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  copilotChipSim: {
    borderColor: BOT_THEME.borderAmber,
    backgroundColor: '#1C1612',
  },
  copilotEyebrow: {
    color: BOT_THEME.cyan,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  copilotTitle: {
    color: BOT_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
});
