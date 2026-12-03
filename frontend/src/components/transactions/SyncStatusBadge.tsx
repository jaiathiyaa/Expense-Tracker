import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SyncStatus } from '../../services/dashboardService';
import { useSettings } from '../../context/SettingsContext';

interface SyncStatusBadgeProps {
  status?: SyncStatus;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({ status }) => {
  const { isDark } = useSettings();

  if (!status || status === 'synced') {
    return null;
  }

  if (status === 'syncing') {
    const iconColor = isDark ? '#A5B4FC' : '#4338CA';
    return (
      <View style={[styles.badge, styles.syncingBadge, isDark && { backgroundColor: '#1E1B4B' }]}>
        <Ionicons name="sync" size={10} color={iconColor} style={styles.icon} />
        <Text style={[styles.text, styles.syncingText, isDark && { color: iconColor }]}>Syncing</Text>
      </View>
    );
  }

  if (status === 'failed') {
    const iconColor = isDark ? '#FCA5A5' : '#DC2626';
    return (
      <View style={[styles.badge, styles.failedBadge, isDark && { backgroundColor: '#450A0A' }]}>
        <Ionicons name="alert-circle" size={10} color={iconColor} style={styles.icon} />
        <Text style={[styles.text, styles.failedText, isDark && { color: iconColor }]}>Sync Failed</Text>
      </View>
    );
  }

  // Pending
  const pendingColor = isDark ? '#FCD34D' : '#D97706';
  const pendingTextColor = isDark ? '#FCD34D' : '#B45309';
  return (
    <View style={[styles.badge, styles.pendingBadge, isDark && { backgroundColor: '#451A03' }]}>
      <Ionicons name="cloud-upload-outline" size={10} color={pendingColor} style={styles.icon} />
      <Text style={[styles.text, styles.pendingText, { color: pendingTextColor }]}>Pending Sync</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginTop: 3,
  },
  icon: {
    marginRight: 3,
  },
  text: {
    fontSize: 10,
    fontWeight: '600',
  },
  pendingBadge: {
    backgroundColor: '#FEF3C7',
  },
  pendingText: {
    color: '#B45309',
  },
  syncingBadge: {
    backgroundColor: '#E0E7FF',
  },
  syncingText: {
    color: '#4338CA',
  },
  failedBadge: {
    backgroundColor: '#FEE2E2',
  },
  failedText: {
    color: '#DC2626',
  },
});
