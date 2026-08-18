import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Provider } from 'react-redux';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { store } from './src/store';
import { loadBaseUrl } from './src/api/baseUrl';
import { connectSocket, disconnectSocket } from './src/api/socket';
import RootNavigator from './src/navigation/RootNavigator';
import { colors } from './src/theme';

/**
 * Algo Engine dashboard — monitoring & configuration only.
 * All trading logic lives in the always-on backend.
 *
 * The backend URL is read from device storage before anything dials out,
 * so the app can be repointed at a new engine from Settings without a rebuild.
 */
export default function App() {
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      await loadBaseUrl();
      if (!active) return;
      setReady(true);
      connectSocket();
    })();
    return () => {
      active = false;
      disconnectSocket();
    };
  }, []);

  if (!ready) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <StatusBar style="light" />
        <ActivityIndicator color={colors.blue} />
      </View>
    );
  }

  return (
    <Provider store={store}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <RootNavigator />
      </SafeAreaProvider>
    </Provider>
  );
}
