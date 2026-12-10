import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  FacilityCategoryCode,
  SafeHavenItemDto,
  SafeHavensResponseDto,
} from '../../api/nightIntelligence';
import { getVerificationBadge, NIGHT_THEME } from './nightMapTheme';

interface Props {
  visible: boolean;
  loading: boolean;
  data: SafeHavensResponseDto | null;
  onRefresh: (openNowOnly: boolean, categories?: FacilityCategoryCode[]) => void;
  onSelectHaven: (haven: SafeHavenItemDto) => void;
  onNavigateSafeRoute: (lat: number, lon: number, label: string) => void;
  onClose: () => void;
}

const HAVEN_TABS: Array<{
  key: string;
  label: string;
  categories?: FacilityCategoryCode[];
}> = [
  { key: 'ALL', label: 'All' },
  {
    key: 'MEDICAL',
    label: 'Hospitals',
    categories: ['HOSPITAL', 'CLINIC'],
  },
  { key: 'POLICE', label: 'Police', categories: ['POLICE_STATION'] },
  { key: 'PHARMACY', label: 'Pharmacies', categories: ['PHARMACY'] },
  { key: 'FUEL', label: 'Petrol', categories: ['PETROL_PUMP'] },
  { key: '24_7', label: '24/7 POIs', categories: ['BUSINESS_24_7'] },
  {
    key: 'PARTNER',
    label: 'Partners',
    categories: ['ASSISTANCE_PARTNER'],
  },
];

export function SafeHavenDiscoverySheet({
  visible,
  loading,
  data,
  onRefresh,
  onSelectHaven,
  onNavigateSafeRoute,
  onClose,
}: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [selectedTab, setSelectedTab] = useState<string>('ALL');
  const [openNowOnly, setOpenNowOnly] = useState<boolean>(false);

  const handleSelectTab = (
    key: string,
    categories?: FacilityCategoryCode[],
  ): void => {
    setSelectedTab(key);
    onRefresh(openNowOnly, categories);
  };

  const handleToggleOpenNow = (): void => {
    const next = !openNowOnly;
    setOpenNowOnly(next);
    const activeTab = HAVEN_TABS.find((t) => t.key === selectedTab);
    onRefresh(next, activeTab?.categories);
  };

  const openDirections = async (item: SafeHavenItemDto): Promise<void> => {
    const url =
      Platform.OS === 'android'
        ? `google.navigation:q=${item.lat},${item.lon}`
        : `https://maps.google.com/?daddr=${item.lat},${item.lon}`;
    const can = await Linking.canOpenURL(url).catch(() => false);
    await Linking.openURL(
      can
        ? url
        : `https://www.openstreetmap.org/directions?to=${item.lat}%2C${item.lon}`,
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(20, insets.bottom + 12) },
          ]}
        >
          <View style={styles.header}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={styles.title}>Safe Haven Discovery</Text>
              <Text style={styles.subtitle}>
                Verified nearby assistance & staffed facilities
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>

          <View style={styles.disclaimerBox}>
            <Text style={styles.disclaimerText}>
              {data?.partnerDisclaimer ??
                'Commercial POIs (pharmacies, fuel pumps, 24/7 businesses) are shown for visibility only and are not emergency partners unless badged.'}
            </Text>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.tabsScroll}
            contentContainerStyle={styles.tabsRow}
          >
            {HAVEN_TABS.map((tab) => {
              const active = selectedTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  style={[styles.tab, active && styles.tabActive]}
                  onPress={() => handleSelectTab(tab.key, tab.categories)}
                >
                  <Text
                    style={[styles.tabText, active && styles.tabTextActive]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              style={[styles.tab, openNowOnly && styles.tabOpenNow]}
              onPress={handleToggleOpenNow}
            >
              <Text
                style={[styles.tabText, openNowOnly && styles.tabTextActive]}
              >
                Open Now (Verified)
              </Text>
            </Pressable>
          </ScrollView>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={NIGHT_THEME.accentSky} />
              <Text style={styles.emptyText}>Querying nearby facilities...</Text>
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false}>
              {(!data || data.havens.length === 0) && (
                <View style={styles.centerBox}>
                  <Text style={styles.emptyText}>
                    No matching verified facilities found within{' '}
                    {((data?.radiusMeters ?? 3500) / 1000).toFixed(1)} km.
                  </Text>
                </View>
              )}

              {data?.havens.map((haven) => {
                const ver = getVerificationBadge(haven.verificationStatus);
                return (
                  <Pressable
                    key={haven.id}
                    style={styles.card}
                    onPress={() => onSelectHaven(haven)}
                  >
                    <View style={styles.cardTop}>
                      <Text style={styles.cardTitle}>{haven.name}</Text>
                      <Text style={styles.distanceText}>
                        {haven.distanceMeters < 1000
                          ? `${haven.distanceMeters} m`
                          : `${(haven.distanceMeters / 1000).toFixed(2)} km`}
                      </Text>
                    </View>
                    <View style={styles.badgeRow}>
                      <View style={[styles.badge, { backgroundColor: ver.bg }]}>
                        <Text style={[styles.badgeText, { color: ver.fg }]}>
                          {haven.category.replace(/_/g, ' ')} • {ver.label}
                        </Text>
                      </View>
                      {haven.isAssistancePartner && (
                        <View
                          style={[
                            styles.badge,
                            { backgroundColor: 'rgba(34, 211, 238, 0.22)' },
                          ]}
                        >
                          <Text
                            style={[styles.badgeText, { color: '#22D3EE' }]}
                          >
                            ASSISTANCE PARTNER
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.hoursText}>
                      Hours:{' '}
                      {haven.openingHours
                        ? `${haven.openingHours}${
                            haven.isOpenNow === true
                              ? ' (Open now)'
                              : haven.isOpenNow === false
                                ? ' (Closed)'
                                : ''
                          }`
                        : 'Unverified / Unknown'}
                    </Text>
                    <Text style={styles.sourceText}>
                      {haven.lat.toFixed(5)}, {haven.lon.toFixed(5)} •{' '}
                      {haven.source}
                    </Text>
                    <View style={styles.cardActions}>
                      <Pressable
                        style={styles.navBtn}
                        onPress={() =>
                          onNavigateSafeRoute(haven.lat, haven.lon, haven.name)
                        }
                      >
                        <Text style={styles.navBtnText}>Safe Route</Text>
                      </Pressable>
                      <Pressable
                        style={styles.dirBtn}
                        onPress={() => void openDirections(haven)}
                      >
                        <Text style={styles.dirBtnText}>Directions</Text>
                      </Pressable>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: NIGHT_THEME.bgSurface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
    maxHeight: '84%',
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    color: NIGHT_THEME.textMuted,
    fontSize: 12,
  },
  closeBtn: {
    backgroundColor: NIGHT_THEME.bgCard,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  closeText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  disclaimerBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginBottom: 10,
  },
  disclaimerText: {
    color: '#92400E',
    fontSize: 11,
    lineHeight: 15,
  },
  tabsScroll: {
    maxHeight: 42,
    marginBottom: 10,
  },
  tabsRow: {
    gap: 8,
    alignItems: 'center',
  },
  tab: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  tabActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
    borderColor: NIGHT_THEME.accentSky,
  },
  tabOpenNow: {
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    borderColor: NIGHT_THEME.emerald,
  },
  tabText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  tabTextActive: {
    color: NIGHT_THEME.textPrimary,
  },
  centerBox: {
    alignItems: 'center',
    paddingVertical: 28,
    gap: 8,
  },
  emptyText: {
    color: NIGHT_THEME.textMuted,
    fontSize: 13,
    textAlign: 'center',
  },
  card: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
    marginRight: 8,
  },
  distanceText: {
    color: NIGHT_THEME.accentCyan,
    fontSize: 13,
    fontWeight: '700',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  badge: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  hoursText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    marginTop: 6,
  },
  sourceText: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  navBtn: {
    flex: 1,
    backgroundColor: NIGHT_THEME.accentSky,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  navBtnText: {
    color: NIGHT_THEME.bgDeep,
    fontSize: 12,
    fontWeight: '700',
  },
  dirBtn: {
    flex: 1,
    backgroundColor: NIGHT_THEME.bgCardElevated,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
  },
  dirBtnText: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
});
