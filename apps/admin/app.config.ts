import type { ExpoConfig } from 'expo/config';

// The admin app runs on the web alone. It reads the address of its API from /config.json when it starts.
const config: ExpoConfig = {
  name: 'SuperSEO admin',
  slug: 'superseo-admin',
  version: '1.0.0',
  platforms: ['web'],
  userInterfaceStyle: 'dark',
  web: { bundler: 'metro', output: 'single' },
  // It adds a page that lists every address of the app, before any sign-in.
  plugins: [['expo-router', { sitemap: false }]],
};

export default config;
