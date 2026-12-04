import module from 'node:module';

// Controllable shared mock state for unit tests
const state = {
  platformOS: 'web',
  nativeModules: {
    SmsDetectionModule: null,
    FileExportModule: null,
  },
  appStateListeners: new Set(),
  smsListeners: new Set(),
  smsNotificationTapListeners: new Set(),
  appearanceScheme: 'light',
  appearanceListeners: new Set(),
  secureStoreMap: new Map(),
  secureStoreError: null,
  sqliteOpenFn: null,
  netInfoState: { isConnected: true, isInternetReachable: true },
  netInfoListeners: new Set(),
  speechModule: null,
};

globalThis.__TEST_MOCKS__ = state;
globalThis.__resetTestMocks__ = () => {
  state.platformOS = 'web';
  state.nativeModules.SmsDetectionModule = null;
  state.nativeModules.FileExportModule = null;
  state.smsListeners.clear();
  state.smsNotificationTapListeners.clear();
  state.appearanceScheme = 'light';
  state.appearanceListeners.clear();
  state.secureStoreMap.clear();
  state.secureStoreError = null;
  state.sqliteOpenFn = null;
  state.netInfoState = { isConnected: true, isInternetReachable: true };
  state.speechModule = null;
};

const mockReactNative = {
  Platform: {
    get OS() {
      return state.platformOS;
    },
    set OS(val) {
      state.platformOS = val;
    },
    select(spec) {
      return spec[state.platformOS] ?? spec.default;
    },
  },
  NativeModules: new Proxy(
    {},
    {
      get(_target, prop) {
        return state.nativeModules[prop] ?? null;
      },
      set(_target, prop, value) {
        state.nativeModules[prop] = value;
        return true;
      },
    }
  ),
  NativeEventEmitter: class NativeEventEmitter {
    constructor(_nativeModule) {}
    addListener(eventName, cb) {
      if (eventName === 'onIncomingSms') {
        state.smsListeners.add(cb);
        return {
          remove: () => state.smsListeners.delete(cb),
        };
      }
      if (eventName === 'onSmsNotificationTap') {
        state.smsNotificationTapListeners.add(cb);
        return {
          remove: () => state.smsNotificationTapListeners.delete(cb),
        };
      }
      return { remove: () => {} };
    }
  },
  AppState: {
    addEventListener(_event, cb) {
      state.appStateListeners.add(cb);
      return {
        remove: () => state.appStateListeners.delete(cb),
      };
    },
  },
  Appearance: {
    getColorScheme() {
      return state.appearanceScheme;
    },
    addChangeListener(cb) {
      state.appearanceListeners.add(cb);
      return {
        remove: () => state.appearanceListeners.delete(cb),
      };
    },
  },
  Alert: {
    alert: () => {},
  },
};

const mockExpoSqlite = {
  async openDatabaseAsync(name) {
    if (state.sqliteOpenFn) {
      return state.sqliteOpenFn(name);
    }
    throw new Error('SQLite mocked as unavailable unless sqliteOpenFn is configured');
  },
};

const mockExpoSecureStore = {
  async getItemAsync(key) {
    if (state.secureStoreError) throw state.secureStoreError;
    return state.secureStoreMap.has(key) ? state.secureStoreMap.get(key) : null;
  },
  async setItemAsync(key, value) {
    if (state.secureStoreError) throw state.secureStoreError;
    state.secureStoreMap.set(key, value);
  },
  async deleteItemAsync(key) {
    if (state.secureStoreError) throw state.secureStoreError;
    state.secureStoreMap.delete(key);
  },
};

const mockNetInfo = {
  default: {
    async fetch() {
      return state.netInfoState;
    },
    addEventListener(cb) {
      state.netInfoListeners.add(cb);
      return () => state.netInfoListeners.delete(cb);
    },
  },
  async fetch() {
    return state.netInfoState;
  },
  addEventListener(cb) {
    state.netInfoListeners.add(cb);
    return () => state.netInfoListeners.delete(cb);
  },
};

const mockSpeechRecognition = new Proxy(
  {},
  {
    get(_target, prop) {
      if (prop === 'ExpoSpeechRecognitionModule') {
        return state.speechModule;
      }
      if (prop === '__esModule') return true;
      return undefined;
    },
  }
);

const MOCK_MAP = {
  'react-native': mockReactNative,
  'expo-sqlite': mockExpoSqlite,
  'expo-secure-store': mockExpoSecureStore,
  '@react-native-community/netinfo': mockNetInfo,
  'expo-speech-recognition': mockSpeechRecognition,
};

// Intercept CommonJS require()
const origLoad = module.Module._load;
module.Module._load = function (request, parent, isMain) {
  if (Object.prototype.hasOwnProperty.call(MOCK_MAP, request)) {
    return MOCK_MAP[request];
  }
  return origLoad.apply(this, arguments);
};

// Intercept ESM imports via Node 24 registerHooks
const VIRTUAL_PREFIX = 'mock-rn-expo://';
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(MOCK_MAP, specifier)) {
      return {
        shortCircuit: true,
        url: `${VIRTUAL_PREFIX}${encodeURIComponent(specifier)}`,
      };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(VIRTUAL_PREFIX)) {
      const specifier = decodeURIComponent(url.slice(VIRTUAL_PREFIX.length));
      if (specifier === 'react-native') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            const m = globalThis.__TEST_MOCKS_MODULES__['react-native'];
            export const Platform = m.Platform;
            export const NativeModules = m.NativeModules;
            export const NativeEventEmitter = m.NativeEventEmitter;
            export const AppState = m.AppState;
            export const Appearance = m.Appearance;
            export const Alert = m.Alert;
            export default m;
          `,
        };
      }
      if (specifier === 'expo-sqlite') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            const m = globalThis.__TEST_MOCKS_MODULES__['expo-sqlite'];
            export const openDatabaseAsync = m.openDatabaseAsync;
            export default m;
          `,
        };
      }
      if (specifier === 'expo-secure-store') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            const m = globalThis.__TEST_MOCKS_MODULES__['expo-secure-store'];
            export const getItemAsync = m.getItemAsync;
            export const setItemAsync = m.setItemAsync;
            export const deleteItemAsync = m.deleteItemAsync;
            export default m;
          `,
        };
      }
      if (specifier === '@react-native-community/netinfo') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            const m = globalThis.__TEST_MOCKS_MODULES__['@react-native-community/netinfo'];
            export const fetch = m.fetch;
            export const addEventListener = m.addEventListener;
            export default m.default;
          `,
        };
      }
      if (specifier === 'expo-speech-recognition') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            const m = globalThis.__TEST_MOCKS_MODULES__['expo-speech-recognition'];
            export const ExpoSpeechRecognitionModule = m.ExpoSpeechRecognitionModule;
            export default m;
          `,
        };
      }
    }
    return nextLoad(url, context);
  },
});

globalThis.__TEST_MOCKS_MODULES__ = MOCK_MAP;

