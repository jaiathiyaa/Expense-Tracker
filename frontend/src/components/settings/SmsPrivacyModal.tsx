import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme, getThemeColors } from '../../theme';
import { useSettings } from '../../context/SettingsContext';
import { PrimaryButton } from '../PrimaryButton';

interface SmsPrivacyModalProps {
  visible: boolean;
  onClose: () => void;
}

export const SmsPrivacyModal: React.FC<SmsPrivacyModalProps> = ({
  visible,
  onClose,
}) => {
  const { isDark } = useSettings();
  const colors = getThemeColors(isDark);

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={onClose}
        />

        <View style={[styles.dialogCard, theme.shadows.medium, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {/* Header */}
          <View style={styles.header}>
            <View style={[styles.iconCircle, isDark && { backgroundColor: colors.successLight }]}>
              <Ionicons name="shield-checkmark" size={24} color={colors.success} />
            </View>
            <View style={styles.headerText}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>SMS Privacy & Control</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Zero-upload local transaction parsing</Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeButton, { backgroundColor: colors.surfaceSubtle }]}
              accessibilityRole="button"
              accessibilityLabel="Close dialog"
            >
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
            {/* Principle 1 */}
            <View style={[styles.item, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
              <View style={styles.itemHeader}>
                <Ionicons name="hardware-chip-outline" size={18} color={colors.success} />
                <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>100% On-Device Local Processing</Text>
              </View>
              <Text style={[styles.itemText, { color: colors.textSecondary }]}>
                All bank transaction parsing happens strictly in memory on your Android device. Raw SMS bodies are never uploaded to any remote server, third-party analytics, or AI services.
              </Text>
            </View>

            {/* Principle 2 */}
            <View style={[styles.item, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
              <View style={styles.itemHeader}>
                <Ionicons name="lock-closed-outline" size={18} color={colors.success} />
                <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>OTPs & Personal Messages Ignored</Text>
              </View>
              <Text style={[styles.itemText, { color: colors.textSecondary }]}>
                The parser strictly targets bank debit and credit transactions. One-Time Passwords (OTPs), personal conversations, verification codes, and marketing messages are automatically identified and discarded.
              </Text>
            </View>

            {/* Principle 3 */}
            <View style={[styles.item, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
              <View style={styles.itemHeader}>
                <Ionicons name="checkmark-done-circle-outline" size={18} color={colors.success} />
                <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>Mandatory User Review</Text>
              </View>
              <Text style={[styles.itemText, { color: colors.textSecondary }]}>
                Incoming bank transactions are placed in an unconfirmed review queue. Nothing is silently imported into your official records until you review, edit, and confirm it.
              </Text>
            </View>

            {/* Principle 4 */}
            <View style={[styles.item, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
              <View style={styles.itemHeader}>
                <Ionicons name="toggle-outline" size={18} color={colors.success} />
                <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>Explicit Opt-In & Revocable</Text>
              </View>
              <Text style={[styles.itemText, { color: colors.textSecondary }]}>
                Automatic detection is disabled by default and requires explicit user opt-in. You can toggle it off anytime in Settings or revoke SMS permissions in your phone's Android Settings. Manual copy-paste import is always available.
              </Text>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <PrimaryButton
              title="Understood"
              onPress={onClose}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.lg,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  dialogCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.xl,
    width: '100%',
    maxHeight: '80%',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#D1FAE5',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: theme.spacing.md,
  },
  headerText: {
    flex: 1,
  },
  title: {
    ...theme.typography.title,
    fontSize: 18,
    color: theme.colors.textPrimary,
  },
  subtitle: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  closeButton: {
    padding: theme.spacing.xs,
  },
  body: {
    padding: theme.spacing.lg,
  },
  item: {
    marginBottom: theme.spacing.lg,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  itemTitle: {
    ...theme.typography.body,
    fontWeight: '700',
    color: theme.colors.textPrimary,
    fontSize: 14,
  },
  itemText: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    lineHeight: 18,
    fontSize: 13,
  },
  footer: {
    padding: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
});
