/** The bundler's configuration of both apps. Each has a metro.config.js that calls this with its folder. */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';

/** @param {string} app The folder of the app. */
export function superseoMetroConfig(app) {
  // The bundler is a dependency of the apps and not of this folder.
  const require = createRequire(join(app, 'package.json'));
  const { getDefaultConfig } = require('expo/metro-config');
  const config = getDefaultConfig(app);

  // The configuration of the app, with the address of the API of a phone build, is written into a file that the
  // bundler keeps. Without this it would keep the one of the build before.
  const { exp } = require('expo/config').getConfig(app, {
    isPublicConfig: true,
    skipSDKVersionRequirement: true,
  });
  const configured = createHash('sha256').update(JSON.stringify(exp)).digest('hex');
  config.cacheVersion = `${config.cacheVersion ?? ''} ${configured}`;

  // Zod carries its own messages in fifty languages, a third of a megabyte that nothing here reads: what a
  // person sees comes from packages/i18n. Zod itself takes its English from a file of its own.
  config.resolver.resolveRequest = (context, name, platform) =>
    /^\.\.?\/locales\/index\.js$/.test(name) && /[\\/]zod[\\/]v4[\\/]/.test(context.originModulePath)
      ? { type: 'empty' }
      : context.resolveRequest(context, name, platform);

  // The development server answers /config.json, as the web server does in production.
  config.server.enhanceMiddleware = (metro) => (request, response, next) => {
    if (request.url !== '/config.json') return metro(request, response, next);
    response.setHeader('content-type', 'application/json; charset=utf-8');
    response.setHeader('cache-control', 'no-store');
    const { SUPERSEO_API_ORIGIN: api_origin, WEBPUSH_PUBLIC_KEY: web_push_key = '' } = process.env;
    return response.end(JSON.stringify({ api_origin, web_push_key }));
  };
  return config;
}
