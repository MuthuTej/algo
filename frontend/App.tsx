import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { Provider } from 'react-redux';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { store } from './src/store';
import { connectSocket, disconnectSocket } from './src/api/socket';
import RootNavigator from './src/navigation/RootNavigator';

/**
 * Algo Engine dashboard — monitoring & configuration only.
 * All trading logic lives in the always-on backend.
 */
export default function App() {
  React.useEffect(() => {
    connectSocket();
    return () => disconnectSocket();
  }, []);

  return (
    <Provider store={store}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <RootNavigator />
      </SafeAreaProvider>
    </Provider>
  );
}
