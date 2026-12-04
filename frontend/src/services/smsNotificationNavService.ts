import { navigationRef } from '../navigation/navigationRef';
import {
  nativeSmsModule,
  SmsNotificationTapEvent,
} from '../services/nativeSmsModule';

export interface NotificationNavAdapter {
  isReady: () => boolean;
  getCurrentRouteName: () => string | undefined;
  navigateToSmsImport: (params: { fromNotification: boolean; smsId?: string }) => void;
  setSmsImportParams?: (params: { fromNotification: boolean; smsId?: string }) => void;
}

export interface NotificationTapSource {
  consumePendingNotificationRoute: () => Promise<SmsNotificationTapEvent | null>;
  subscribeToNotificationTap: (
    listener: (event: SmsNotificationTapEvent) => void
  ) => () => void;
  cancelSmsNotifications?: () => Promise<boolean>;
}

const defaultNavAdapter: NotificationNavAdapter = {
  isReady: () => navigationRef.isReady(),
  getCurrentRouteName: () => navigationRef.getCurrentRoute()?.name,
  navigateToSmsImport: (params) => {
    if (navigationRef.isReady()) {
      navigationRef.navigate('SmsImport', params);
    }
  },
  setSmsImportParams: (params) => {
    if (navigationRef.isReady()) {
      navigationRef.setParams(params as any);
    }
  },
};

export interface SmsNotificationNavController {
  handleTapEvent: (event: SmsNotificationTapEvent) => void;
  syncStateAndFlush: (state: {
    isAuthenticated: boolean;
    isLoading: boolean;
    isNavReady: boolean;
  }) => Promise<boolean>;
  start: () => void;
  stop: () => void;
  reset: () => void;
  getPendingTap: () => SmsNotificationTapEvent | null;
}

export function createSmsNotificationNavController(
  navAdapter: NotificationNavAdapter = defaultNavAdapter,
  source?: NotificationTapSource
): SmsNotificationNavController {
  let pendingTap: SmsNotificationTapEvent | null = null;
  let unsubscribeTap: (() => void) | null = null;
  let lastState = {
    isAuthenticated: false,
    isLoading: true,
    isNavReady: false,
  };
  let isCheckingNative = false;
  let lastDispatchedSignature: string | null = null;
  let lastDispatchedAt = 0;

  const resolveSource = (): NotificationTapSource => {
    if (source) return source;
    return {
      consumePendingNotificationRoute: () => nativeSmsModule.consumePendingNotificationRoute(),
      subscribeToNotificationTap: (listener) => nativeSmsModule.subscribeToNotificationTap(listener),
      cancelSmsNotifications: () => nativeSmsModule.cancelSmsNotifications(),
    };
  };

  const makeSignature = (event: SmsNotificationTapEvent): string =>
    `${event.route || 'SmsImport'}::${event.smsId || 'any'}`;

  const tryDispatchPending = (): boolean => {
    if (!pendingTap) return false;
    if (lastState.isLoading || !lastState.isAuthenticated || !lastState.isNavReady) {
      return false;
    }
    if (!navAdapter.isReady()) {
      return false;
    }

    const tap = pendingTap;
    pendingTap = null;

    const sig = makeSignature(tap);
    const now = Date.now();
    // Guard against double execution when native both emits event and leaves cold-start extra
    if (lastDispatchedSignature === sig && now - lastDispatchedAt < 1500) {
      return false;
    }

    lastDispatchedSignature = sig;
    lastDispatchedAt = now;

    const params = {
      fromNotification: true,
      ...(tap.smsId ? { smsId: tap.smsId } : {}),
    };

    const currentRoute = navAdapter.getCurrentRouteName();
    if (currentRoute === 'SmsImport' && navAdapter.setSmsImportParams) {
      navAdapter.setSmsImportParams(params);
    } else {
      navAdapter.navigateToSmsImport(params);
    }

    resolveSource().cancelSmsNotifications?.().catch(() => {});
    return true;
  };

  const handleTapEvent = (event: SmsNotificationTapEvent) => {
    if (!event || (event.route && event.route !== 'SmsImport')) return;
    pendingTap = {
      route: 'SmsImport',
      smsId: event.smsId,
    };
    tryDispatchPending();
  };

  const syncStateAndFlush = async (state: {
    isAuthenticated: boolean;
    isLoading: boolean;
    isNavReady: boolean;
  }): Promise<boolean> => {
    lastState = { ...state };
    if (state.isLoading || !state.isAuthenticated || !state.isNavReady) {
      return false;
    }

    if (!pendingTap && !isCheckingNative) {
      isCheckingNative = true;
      try {
        const nativePending = await resolveSource().consumePendingNotificationRoute();
        if (nativePending && (!nativePending.route || nativePending.route === 'SmsImport')) {
          pendingTap = {
            route: 'SmsImport',
            smsId: nativePending.smsId,
          };
        }
      } catch {
        // Ignore bridge read failures safely
      } finally {
        isCheckingNative = false;
      }
    }

    return tryDispatchPending();
  };

  const start = () => {
    if (unsubscribeTap) return;
    unsubscribeTap = resolveSource().subscribeToNotificationTap((event) => {
      // Clear native pending queue item when live event arrives so it is not replayed twice
      resolveSource().consumePendingNotificationRoute().catch(() => {});
      handleTapEvent(event);
    });
  };

  const stop = () => {
    if (unsubscribeTap) {
      unsubscribeTap();
      unsubscribeTap = null;
    }
  };

  const reset = () => {
    pendingTap = null;
    lastState = { isAuthenticated: false, isLoading: true, isNavReady: false };
    isCheckingNative = false;
    lastDispatchedSignature = null;
    lastDispatchedAt = 0;
  };

  return {
    handleTapEvent,
    syncStateAndFlush,
    start,
    stop,
    reset,
    getPendingTap: () => pendingTap,
  };
}

export const smsNotificationNavService = createSmsNotificationNavController();
export default smsNotificationNavService;

