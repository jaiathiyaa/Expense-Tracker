import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { SettingsProvider, useSettings } from './src/context/SettingsContext';
import { AppNavigator } from './src/navigation/AppNavigator';
import { navigationRef } from './src/navigation/navigationRef';
import { smsNotificationNavService } from './src/services/smsNotificationNavService';

import { NavigationLightTheme, NavigationDarkTheme } from './src/theme';

function ThemedNavigation() {
  const { isDark } = useSettings();
  const { isAuthenticated, isLoading } = useAuth();
  const [isNavReady, setIsNavReady] = useState(false);

  useEffect(() => {
    smsNotificationNavService.start();
    return () => {
      smsNotificationNavService.stop();
    };
  }, []);

  useEffect(() => {
    smsNotificationNavService.syncStateAndFlush({
      isAuthenticated,
      isLoading,
      isNavReady,
    });
  }, [isAuthenticated, isLoading, isNavReady]);

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={() => setIsNavReady(true)}
      theme={isDark ? NavigationDarkTheme : NavigationLightTheme}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AppNavigator />
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <SettingsProvider>
          <ThemedNavigation />
        </SettingsProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
