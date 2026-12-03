import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme, getThemeColors } from '../../theme';
import { useSettings } from '../../context/SettingsContext';
import {
  formatReadableTime,
  updateTimePreservingDate,
} from '../../utils/dateTimeHelpers';

interface TimePickerFieldProps {
  selectedDate: Date;
  onSelectTime: (updatedDate: Date) => void;
  error?: string;
  disabled?: boolean;
}

const MINUTE_PRESETS = [0, 15, 30, 45];

export const TimePickerField: React.FC<TimePickerFieldProps> = ({
  selectedDate,
  onSelectTime,
  error,
  disabled = false,
}) => {
  const { isDark } = useSettings();
  const colors = getThemeColors(isDark);
  const [modalVisible, setModalVisible] = useState(false);

  const safeDate = isNaN(selectedDate?.getTime()) ? new Date() : selectedDate;
  const initialHour24 = safeDate.getHours();
  const [hour12, setHour12] = useState<number>(initialHour24 % 12 === 0 ? 12 : initialHour24 % 12);
  const [minute, setMinute] = useState<number>(safeDate.getMinutes());
  const [isPm, setIsPm] = useState<boolean>(initialHour24 >= 12);

  const openPicker = () => {
    if (disabled) return;
    const h24 = safeDate.getHours();
    setHour12(h24 % 12 === 0 ? 12 : h24 % 12);
    setMinute(safeDate.getMinutes());
    setIsPm(h24 >= 12);
    setModalVisible(true);
  };

  const handleSetNow = () => {
    const now = new Date();
    const h24 = now.getHours();
    setHour12(h24 % 12 === 0 ? 12 : h24 % 12);
    setMinute(now.getMinutes());
    setIsPm(h24 >= 12);
  };

  const handleConfirm = () => {
    const hour24 = isPm
      ? hour12 === 12 ? 12 : hour12 + 12
      : hour12 === 12 ? 0 : hour12;
    const updated = updateTimePreservingDate(safeDate, hour24, minute);
    onSelectTime(updated);
    setModalVisible(false);
  };

  const stepHour = (delta: number) => {
    setHour12((prev) => {
      const next = ((prev - 1 + delta + 12) % 12) + 1;
      return next;
    });
  };

  const stepMinute = (delta: number) => {
    setMinute((prev) => (prev + delta + 60) % 60);
  };

  return (
    <View style={styles.container}>
      <Text style={[styles.label, { color: colors.textPrimary }]}>Time</Text>

      <TouchableOpacity
        style={[
          styles.fieldButton,
          { backgroundColor: colors.surface, borderColor: colors.border },
          error ? { borderColor: colors.error, backgroundColor: colors.errorLight } : null,
          disabled && styles.fieldDisabled,
        ]}
        onPress={openPicker}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Selected time: ${formatReadableTime(safeDate)}. Tap to change.`}
      >
        <View style={styles.fieldLeft}>
          <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="time-outline" size={20} color={colors.primary} />
          </View>
          <Text style={[styles.fieldText, { color: colors.textPrimary }]}>
            {formatReadableTime(safeDate)}
          </Text>
        </View>

        <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
      </TouchableOpacity>

      {error ? (
        <Text style={[styles.errorText, { color: colors.error }]} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.backdrop}
            activeOpacity={1}
            onPress={() => setModalVisible(false)}
          />

          <View style={[styles.modalSheet, { backgroundColor: colors.surface }]}>
            <View style={[styles.grabber, { backgroundColor: colors.border }]} />

            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Select Time</Text>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                style={styles.closeBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Quick "Now" Button */}
            <View style={styles.quickRow}>
              <TouchableOpacity
                style={[styles.presetChip, { backgroundColor: colors.primaryLight, borderColor: colors.primary }]}
                onPress={handleSetNow}
                activeOpacity={0.75}
              >
                <Ionicons name="flash-outline" size={14} color={colors.primary} />
                <Text style={[styles.presetChipText, { color: colors.primary }]}>Use Current Time</Text>
              </TouchableOpacity>
            </View>

            {/* Hour / Minute / AM-PM Controls */}
            <View style={styles.controlsRow}>
              {/* Hour */}
              <View style={[styles.unitBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
                <TouchableOpacity onPress={() => stepHour(1)} style={styles.stepBtn} activeOpacity={0.7}>
                  <Ionicons name="chevron-up" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
                <Text style={[styles.unitValue, { color: colors.textPrimary }]}>
                  {String(hour12).padStart(2, '0')}
                </Text>
                <Text style={[styles.unitLabel, { color: colors.textMuted }]}>Hour</Text>
                <TouchableOpacity onPress={() => stepHour(-1)} style={styles.stepBtn} activeOpacity={0.7}>
                  <Ionicons name="chevron-down" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>

              <Text style={[styles.colon, { color: colors.textPrimary }]}>:</Text>

              {/* Minute */}
              <View style={[styles.unitBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
                <TouchableOpacity onPress={() => stepMinute(1)} style={styles.stepBtn} activeOpacity={0.7}>
                  <Ionicons name="chevron-up" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
                <Text style={[styles.unitValue, { color: colors.textPrimary }]}>
                  {String(minute).padStart(2, '0')}
                </Text>
                <Text style={[styles.unitLabel, { color: colors.textMuted }]}>Min</Text>
                <TouchableOpacity onPress={() => stepMinute(-1)} style={styles.stepBtn} activeOpacity={0.7}>
                  <Ionicons name="chevron-down" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>

              {/* AM / PM Toggle */}
              <View style={styles.amPmCol}>
                <TouchableOpacity
                  style={[
                    styles.amPmBtn,
                    { backgroundColor: !isPm ? colors.primary : colors.surfaceSubtle, borderColor: !isPm ? colors.primary : colors.border },
                  ]}
                  onPress={() => setIsPm(false)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.amPmText, { color: !isPm ? '#FFFFFF' : colors.textPrimary }]}>AM</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.amPmBtn,
                    { backgroundColor: isPm ? colors.primary : colors.surfaceSubtle, borderColor: isPm ? colors.primary : colors.border },
                  ]}
                  onPress={() => setIsPm(true)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.amPmText, { color: isPm ? '#FFFFFF' : colors.textPrimary }]}>PM</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Quick Minute Chips */}
            <View style={styles.minPresetRow}>
              {MINUTE_PRESETS.map((m) => {
                const active = minute === m;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[
                      styles.minChip,
                      {
                        backgroundColor: active ? colors.primaryLight : colors.surfaceSubtle,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                    onPress={() => setMinute(m)}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.minChipText,
                        { color: active ? colors.primary : colors.textSecondary },
                      ]}
                    >
                      :{String(m).padStart(2, '0')}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Actions */}
            <View style={styles.actionButtons}>
              <TouchableOpacity
                style={[styles.cancelButton, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}
                onPress={() => setModalVisible(false)}
                activeOpacity={0.7}
              >
                <Text style={[styles.cancelButtonText, { color: colors.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.confirmButton, { backgroundColor: colors.primary }]}
                onPress={handleConfirm}
                activeOpacity={0.85}
              >
                <Text style={styles.confirmButtonText}>Confirm Time</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: theme.spacing.lg,
  },
  label: {
    ...theme.typography.caption,
    fontWeight: '600',
    marginBottom: theme.spacing.xs + 2,
    fontSize: 13,
  },
  fieldButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    minHeight: 56,
  },
  fieldDisabled: {
    opacity: 0.6,
  },
  fieldLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: theme.spacing.md,
  },
  fieldText: {
    ...theme.typography.bodyBold,
    fontSize: 15,
  },
  errorText: {
    ...theme.typography.caption,
    fontSize: 11,
    marginTop: theme.spacing.xs,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
  },
  modalSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: theme.spacing.xl,
    paddingBottom: 32,
    paddingTop: theme.spacing.sm,
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: theme.spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  modalTitle: {
    ...theme.typography.title,
    fontSize: 18,
  },
  closeBtn: {
    padding: 4,
  },
  quickRow: {
    flexDirection: 'row',
    marginBottom: theme.spacing.lg,
  },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs + 2,
    borderRadius: theme.borderRadius.full,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginBottom: theme.spacing.lg,
  },
  unitBox: {
    width: 84,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
  },
  stepBtn: {
    paddingVertical: 6,
    paddingHorizontal: 16,
  },
  unitValue: {
    fontSize: 28,
    fontWeight: '800',
  },
  unitLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  colon: {
    fontSize: 26,
    fontWeight: '800',
  },
  amPmCol: {
    gap: 8,
    marginLeft: 6,
  },
  amPmBtn: {
    width: 58,
    paddingVertical: 12,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    alignItems: 'center',
  },
  amPmText: {
    fontSize: 14,
    fontWeight: '700',
  },
  minPresetRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: theme.spacing.xl,
  },
  minChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.full,
    borderWidth: 1,
  },
  minChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  actionButtons: {
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    alignItems: 'center',
  },
  cancelButtonText: {
    ...theme.typography.button,
    fontSize: 14,
  },
  confirmButton: {
    flex: 2,
    paddingVertical: 14,
    borderRadius: theme.borderRadius.md,
    alignItems: 'center',
  },
  confirmButtonText: {
    ...theme.typography.button,
    fontSize: 14,
    color: '#FFFFFF',
  },
});

