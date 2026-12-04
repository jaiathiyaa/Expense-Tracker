import React from 'react';
import { View, ActivityIndicator, StyleSheet, Text } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { RootStackParamList } from './types';
import { useAuth } from '../context/AuthContext';
import { GetStartedScreen } from '../screens/GetStartedScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { AddTransactionScreen } from '../screens/AddTransactionScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { SmartFeaturesScreen } from '../screens/SmartFeaturesScreen';
import { SmsImportScreen } from '../screens/SmsImportScreen';
import { SmsReliabilityScreen } from '../screens/SmsReliabilityScreen';
import { NotificationCenterScreen } from '../screens/NotificationCenterScreen';
import { VoiceEntryScreen } from '../screens/VoiceEntryScreen';
import { AiAssistantScreen } from '../screens/AiAssistantScreen';
import { MainTabNavigator } from './MainTabNavigator';
import { useSettings } from '../context/SettingsContext';
import { theme, darkColors, lightColors } from '../theme';
import { Ionicons } from '@expo/vector-icons';

const Stack = createNativeStackNavigator<RootStackParamList>();

export const AppNavigator: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const { isDark } = useSettings();

  if (isLoading) {
    return (
      <View style={[styles.loadingContainer, isDark && styles.loadingContainerDark]}>
        <View style={styles.splashBrand}>
          <View style={[styles.logoCircle, isDark && styles.logoCircleDark]}>
            <Ionicons name="wallet" size={32} color={isDark ? '#818CF8' : theme.colors.primary} />
          </View>
          <Text style={[styles.splashTitle, isDark && styles.splashTitleDark]}>Expense Tracker</Text>
          <Text style={[styles.splashSubtitle, isDark && styles.splashSubtitleDark]}>Financial clarity made simple</Text>
        </View>
        <ActivityIndicator size="large" color={isDark ? '#818CF8' : theme.colors.primary} style={styles.spinner} />
      </View>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: isDark ? darkColors.background : lightColors.background },
        animation: 'slide_from_right',
      }}
    >
      {isAuthenticated ? (
        <>
          <Stack.Screen name="MainTabs" component={MainTabNavigator} />
          <Stack.Screen
            name="AddTransaction"
            component={AddTransactionScreen}
            options={{
              animation: 'slide_from_bottom',
            }}
          />
          <Stack.Screen
            name="Settings"
            component={SettingsScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="SmartFeatures"
            component={SmartFeaturesScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="SmsImport"
            component={SmsImportScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="SmsReliability"
            component={SmsReliabilityScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="NotificationCenter"
            component={NotificationCenterScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="VoiceEntry"
            component={VoiceEntryScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="AiAssistant"
            component={AiAssistantScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
        </>
      ) : (

        <>
          <Stack.Screen name="GetStarted" component={GetStartedScreen} />
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="Register" component={RegisterScreen} />
        </>
      )}
    </Stack.Navigator>
  );
};

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: theme.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.xl,
  },
  splashBrand: {
    alignItems: 'center',
    marginBottom: theme.spacing.xxxl,
  },
  logoCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.md,
    borderWidth: 2,
    borderColor: theme.colors.primary,
  },
  splashTitle: {
    ...theme.typography.title,
    color: theme.colors.textPrimary,
  },
  splashSubtitle: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    marginTop: theme.spacing.xs,
  },
  spinner: {
    marginTop: theme.spacing.md,
  },
  loadingContainerDark: {
    backgroundColor: '#0B0F19',
  },
  logoCircleDark: {
    backgroundColor: '#1E1B4B',
    borderColor: '#6366F1',
  },
  splashTitleDark: {
    color: '#F8FAFC',
  },
  splashSubtitleDark: {
    color: '#94A3B8',
  },
});
