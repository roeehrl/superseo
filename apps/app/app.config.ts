import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ExpoConfig } from 'expo/config';

/**
 * The address of the API is inside a phone build alone. A web build reads /config.json when it starts, so one
 * build serves every deployment and holds no address (scripts/dev-web.sh).
 */
const api = process.env.SUPERSEO_API_ORIGIN;
/** Expo gives a phone its address for push and updates in the name of a project. A web build takes push without it. */
const project = process.env.SUPERSEO_EXPO_PROJECT_ID;
/**
 * Firebase's Android configuration file (infra/FIRST-SETUP.md part 15). Accept EAS's file env variable or a
 * local ./google-services.json when present; omit it otherwise so exports without Firebase config still work.
 */
const googleServicesEnv = process.env.GOOGLE_SERVICES_JSON;
const localGoogleServices = join(import.meta.dirname, 'google-services.json');
const googleServicesFile =
  googleServicesEnv !== undefined && googleServicesEnv.length > 0
    ? googleServicesEnv
    : existsSync(localGoogleServices)
      ? './google-services.json'
      : undefined;

const config: ExpoConfig = {
  name: 'SuperSEO',
  slug: 'superseo',
  version: '1.0.0',
  // superseo://sign-in is where the system browser gives back after a sign-in.
  scheme: 'superseo',
  platforms: ['ios', 'android', 'web'],
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: { bundleIdentifier: 'dev.codonic.superseo', supportsTablet: true },
  android: {
    package: 'dev.codonic.superseo',
    adaptiveIcon: { foregroundImage: './assets/icon-foreground.png', backgroundColor: '#F1F4F0' },
    ...(googleServicesFile === undefined ? {} : { googleServicesFile }),
  },
  ...(project === undefined
    ? {}
    : {
        runtimeVersion: { policy: 'appVersion' },
        updates: { url: `https://u.expo.dev/${project}` },
      }),
  web: { bundler: 'metro', output: 'single' },
  plugins: [
    // It adds a page that lists every address, for whoever asks. The addresses are ours to show.
    ['expo-router', { sitemap: false }],
    'expo-font',
    'expo-localization',
    'expo-secure-store',
    ['expo-local-authentication', { faceIDPermission: 'Unlock before you approve something from a notice.' }],
    ['expo-notifications', { icon: './assets/icon-notice.png', color: '#A51F78' }],
    'expo-web-browser',
  ],
  extra: {
    ...(api === undefined ? {} : { api_origin: api }),
    ...(project === undefined ? {} : { eas: { projectId: project } }),
  },
};

export default config;
