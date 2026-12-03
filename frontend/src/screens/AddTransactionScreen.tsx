import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import {
  AddTransactionNavigationProp,
  AddTransactionRouteProp,
} from '../navigation/types';
import { offlineTransactionService } from '../services/offlineTransactionService';
import { FormInput } from '../components/FormInput';
import { PrimaryButton } from '../components/PrimaryButton';
import { ErrorBanner } from '../components/ErrorBanner';
import { TransactionTypeToggle } from '../components/addTransaction/TransactionTypeToggle';
import { AmountInput } from '../components/addTransaction/AmountInput';
import { CategorySelector } from '../components/addTransaction/CategorySelector';
import { DatePickerField } from '../components/addTransaction/DatePickerField';
import { TimePickerField } from '../components/addTransaction/TimePickerField';
import {
  validateTransactionForm,
  ValidationErrors,
} from '../utils/transactionValidation';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../utils/categories';
import { isValidDateTime, toIsoTimestamp } from '../utils/dateTimeHelpers';

export const AddTransactionScreen: React.FC = () => {
  const navigation = useNavigation<AddTransactionNavigationProp>();
  const route = useRoute<AddTransactionRouteProp>();
  const { token, user } = useAuth();
  const { isDark } = useSettings();

  // Navigation params: initialType or editTransaction
  const editTransaction = route.params?.editTransaction;
  const isEditMode = Boolean(editTransaction);
  const initialType = editTransaction?.type || route.params?.initialType || 'EXPENSE';

  const getDefaultCategoryForType = (txType: 'EXPENSE' | 'INCOME') =>
    txType === 'INCOME' ? INCOME_CATEGORIES[0].name : EXPENSE_CATEGORIES[0].name;

  const parseInitialDate = (dateStr?: string): Date => {
    if (dateStr && isValidDateTime(dateStr)) {
      return new Date(dateStr);
    }
    return new Date();
  };

  // Distinct refs for each input to guarantee focus isolation
  const amountInputRef = useRef<any>(null);
  const titleInputRef = useRef<any>(null);
  const descriptionInputRef = useRef<any>(null);

  // Form State (prepopulated cleanly when editing)
  const [type, setType] = useState<'EXPENSE' | 'INCOME'>(initialType);
  const [title, setTitle] = useState(editTransaction?.title || '');
  const [amount, setAmount] = useState(
    editTransaction?.amount !== undefined && editTransaction?.amount !== null
      ? String(editTransaction.amount)
      : ''
  );
  const [category, setCategory] = useState(
    editTransaction?.category || getDefaultCategoryForType(initialType)
  );
  const [date, setDate] = useState<Date>(() => parseInitialDate(editTransaction?.date));
  const [description, setDescription] = useState(editTransaction?.description || '');

  // UI State
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string>('');

  // Sync when route params switch between add / edit targets
  useEffect(() => {
    if (route.params?.editTransaction) {
      const tx = route.params.editTransaction;
      setType(tx.type);
      setTitle(tx.title || '');
      setAmount(tx.amount !== undefined && tx.amount !== null ? String(tx.amount) : '');
      setCategory(tx.category || getDefaultCategoryForType(tx.type));
      setDate(parseInitialDate(tx.date));
      setDescription(tx.description || '');
      setErrors({});
      setServerError(null);
      setSaveSuccess(false);
      setSaveMessage('');
    } else if (route.params?.initialType) {
      setType(route.params.initialType);
      setCategory(getDefaultCategoryForType(route.params.initialType));
    }
  }, [route.params?.editTransaction, route.params?.initialType]);

  // Handle Type Change
  const handleTypeChange = (newType: 'EXPENSE' | 'INCOME') => {
    setType(newType);
    const targetList = newType === 'INCOME' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    const categoryMatchesTarget = targetList.some(
      (c) => c.name.toLowerCase() === category.trim().toLowerCase()
    );
    if (!categoryMatchesTarget) {
      setCategory(targetList[0].name);
    }
    setErrors((prev) => ({ ...prev, type: undefined }));
  };

  const handleReset = () => {
    if (editTransaction) {
      setType(editTransaction.type);
      setTitle(editTransaction.title || '');
      setAmount(String(editTransaction.amount));
      setCategory(editTransaction.category || getDefaultCategoryForType(editTransaction.type));
      setDate(parseInitialDate(editTransaction.date));
      setDescription(editTransaction.description || '');
    } else {
      setTitle('');
      setAmount('');
      setDescription('');
      setDate(new Date());
      setCategory(getDefaultCategoryForType(type));
    }
    setErrors({});
    setServerError(null);
  };

  // Submit Handler (Create or Update)
  const handleSubmit = async () => {
    if (isSubmitting) return; // Prevent double tap
    setServerError(null);

    const activeUserId = user?.id || '';
    if (!activeUserId) {
      setServerError('No active user session. Please log in again.');
      return;
    }

    // Client-side validation
    const validation = validateTransactionForm({
      title,
      amount,
      type,
      category,
      date,
      description,
    });

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      if (editTransaction) {
        const result = await offlineTransactionService.updateTransaction(
          token,
          activeUserId,
          editTransaction,
          {
            title: title.trim(),
            amount: validation.parsedAmount,
            type,
            category: category.trim(),
            description: description.trim() ? description.trim() : null,
            date: toIsoTimestamp(date),
          }
        );

        setSaveSuccess(true);
        if (result.isOffline) {
          setSaveMessage('Pending offline transaction updated. Will sync when connected.');
        } else {
          setSaveMessage('Transaction updated successfully!');
        }
      } else {
        const result = await offlineTransactionService.createTransaction(
          token,
          activeUserId,
          {
            title: title.trim(),
            amount: validation.parsedAmount,
            type,
            category: category.trim(),
            description: description.trim() ? description.trim() : undefined,
            date: toIsoTimestamp(date),
          }
        );

        setSaveSuccess(true);
        if (result.isOffline) {
          setSaveMessage('Saved offline. Transaction will sync automatically when connected.');
        } else {
          setSaveMessage(`${type === 'EXPENSE' ? 'Expense' : 'Income'} recorded successfully!`);
        }
      }

      // Brief delay so user sees success state, then navigate back
      setTimeout(() => {
        if (navigation.canGoBack()) {
          navigation.goBack();
        } else {
          navigation.navigate('MainTabs', { screen: 'Transactions' });
        }
      }, 600);
    } catch (err: any) {
      // Do not clear the form on error - preserve user input
      setServerError(
        err.message ||
          `Failed to ${isEditMode ? 'update' : 'record'} transaction. Your entry draft is preserved. Please try again.`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const isExpense = type === 'EXPENSE';
  const accentColor = isExpense ? theme.colors.error : theme.colors.success;

  return (
    <SafeAreaView style={[styles.safeArea, isDark && styles.safeAreaDark]} edges={['top', 'left', 'right']}>
      {/* Top Navigation Bar */}
      <View style={[styles.navBar, isDark && styles.navBarDark]}>
        <TouchableOpacity
          style={[styles.backButton, isDark && styles.backButtonDark]}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Back to previous screen"
        >
          <Ionicons
            name="chevron-back"
            size={24}
            color={isDark ? '#F8FAFC' : theme.colors.textPrimary}
          />
        </TouchableOpacity>

        <Text style={[styles.screenTitle, isDark && styles.screenTitleDark]}>
          {isEditMode ? 'Edit Transaction' : isExpense ? 'Add Expense' : 'Add Income'}
        </Text>

        <TouchableOpacity
          style={styles.resetButton}
          onPress={handleReset}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Reset form fields"
        >
          <Text style={[styles.resetText, isDark && styles.resetTextDark]}>Reset</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Server Error Banner */}
          <ErrorBanner message={serverError} type="error" />

          {/* Success Banner */}
          {saveSuccess ? (
            <View style={[styles.successBanner, isDark && styles.successBannerDark]}>
              <Ionicons name="checkmark-circle" size={20} color={isDark ? '#34D399' : theme.colors.success} />
              <Text style={[styles.successText, isDark && styles.successTextDark]}>
                {saveMessage || `${isExpense ? 'Expense' : 'Income'} recorded successfully!`}
              </Text>
            </View>
          ) : null}

          {/* Transaction Type Segmented Toggle */}
          <TransactionTypeToggle
            type={type}
            onChangeType={handleTypeChange}
            disabled={isSubmitting}
          />

          {/* Amount Card */}
          <View style={[styles.card, isDark && styles.cardDark, theme.shadows.soft]}>
            <AmountInput
              ref={amountInputRef}
              value={amount}
              onChangeText={(val) => {
                setAmount(val);
                if (errors.amount) {
                  setErrors((prev) => ({ ...prev, amount: undefined }));
                }
              }}
              onSubmitEditing={() => titleInputRef.current?.focus()}
              type={type}
              error={errors.amount}
              editable={!isSubmitting}
            />
          </View>

          {/* Primary Form Fields Card */}
          <View style={[styles.card, isDark && styles.cardDark, theme.shadows.soft]}>
            {/* Title / Merchant Input */}
            <FormInput
              ref={titleInputRef}
              label="Title / Merchant"
              placeholder="e.g. Swiggy, Uber, Rent, Salary"
              value={title}
              onChangeText={(val) => {
                setTitle(val);
                if (errors.title) {
                  setErrors((prev) => ({ ...prev, title: undefined }));
                }
              }}
              returnKeyType="next"
              onSubmitEditing={() => descriptionInputRef.current?.focus()}
              error={errors.title}
              editable={!isSubmitting}
              leftIcon={
                <Ionicons
                  name="pricetag-outline"
                  size={18}
                  color={isDark ? '#94A3B8' : theme.colors.textSecondary}
                />
              }
            />

            {/* Category Selector */}
            <CategorySelector
              selectedCategory={category}
              type={type}
              onSelectCategory={(cat) => {
                setCategory(cat);
                if (errors.category) {
                  setErrors((prev) => ({ ...prev, category: undefined }));
                }
              }}
              error={errors.category}
              disabled={isSubmitting}
            />

            {/* Date Field Picker */}
            <DatePickerField
              selectedDate={date}
              onSelectDate={(newDate) => {
                setDate(newDate);
                if (errors.date) {
                  setErrors((prev) => ({ ...prev, date: undefined }));
                }
              }}
              error={errors.date}
              disabled={isSubmitting}
            />

            {/* Time Field Picker */}
            <TimePickerField
              selectedDate={date}
              onSelectTime={(newDateTime) => {
                setDate(newDateTime);
                if (errors.date) {
                  setErrors((prev) => ({ ...prev, date: undefined }));
                }
              }}
              error={errors.date}
              disabled={isSubmitting}
            />

            {/* Optional Multiline Description */}
            <FormInput
              ref={descriptionInputRef}
              label="Description (Optional)"
              placeholder="Add a note or receipt reference..."
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
              inputStyle={styles.multilineInput}
              editable={!isSubmitting}
              leftIcon={
                <Ionicons
                  name="document-text-outline"
                  size={18}
                  color={isDark ? '#94A3B8' : theme.colors.textSecondary}
                />
              }
            />
          </View>

        </ScrollView>

        {/* Fixed Bottom Save Button Bar */}
        <SafeAreaView edges={['bottom']} style={[styles.bottomBar, isDark && styles.bottomBarDark]}>
          <PrimaryButton
            title={
              isEditMode
                ? 'Update Transaction'
                : `Save ${isExpense ? 'Expense' : 'Income'}`
            }
            onPress={handleSubmit}
            loading={isSubmitting}
            disabled={isSubmitting || saveSuccess}
            style={[
              styles.saveButton,
              { backgroundColor: accentColor },
            ]}
            icon={
              <Ionicons
                name="checkmark"
                size={20}
                color="#FFFFFF"
              />
            }
          />
        </SafeAreaView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  safeAreaDark: {
    backgroundColor: '#0B0F19',
  },
  flexOne: {
    flex: 1,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  navBarDark: {
    backgroundColor: '#151C2C',
    borderBottomColor: '#283548',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: theme.colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonDark: {
    backgroundColor: '#1E293B',
  },
  screenTitle: {
    ...theme.typography.title,
    fontSize: 18,
    color: theme.colors.textPrimary,
  },
  screenTitleDark: {
    color: '#F8FAFC',
  },
  resetButton: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: theme.borderRadius.sm,
  },
  resetText: {
    ...theme.typography.caption,
    fontSize: 13,
    color: theme.colors.textSecondary,
    fontWeight: '600',
  },
  resetTextDark: {
    color: '#94A3B8',
  },
  scrollContent: {
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.md,
    paddingBottom: 24,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: theme.spacing.lg,
  },
  cardDark: {
    backgroundColor: '#151C2C',
    borderColor: '#283548',
  },
  multilineInput: {
    minHeight: 64,
    textAlignVertical: 'top',
    paddingTop: theme.spacing.sm,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.successLight,
    borderWidth: 1,
    borderColor: theme.colors.successBorder,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
    gap: 8,
  },
  successBannerDark: {
    backgroundColor: '#064E3B',
    borderColor: '#047857',
  },
  successText: {
    ...theme.typography.caption,
    color: '#065F46',
    fontWeight: '700',
    fontSize: 13,
  },
  successTextDark: {
    color: '#34D399',
  },
  bottomBar: {
    backgroundColor: theme.colors.surface,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.md,
    paddingBottom: Platform.OS === 'ios' ? 4 : theme.spacing.md,
    ...theme.shadows.medium,
  },
  bottomBarDark: {
    backgroundColor: '#151C2C',
    borderTopColor: '#283548',
  },
  saveButton: {
    minHeight: 52,
    borderRadius: theme.borderRadius.lg,
  },
});
