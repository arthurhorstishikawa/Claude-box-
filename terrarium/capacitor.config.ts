import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'com.terrarium.simulator', appName: 'Terrarium', webDir: 'dist', backgroundColor: '#0f120d', loggingBehavior: 'debug',
  android: { allowMixedContent: false }, ios: { contentInset: 'never', scrollEnabled: false },
};
export default config;
