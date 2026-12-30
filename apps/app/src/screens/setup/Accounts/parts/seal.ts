/** Re-export portable vault sealing and TOTP helpers from `@superseo/screens/sealing`. Chapter 24 section 8. */
export {
  type ParsedAuthenticatorResult,
  type ParsedTotpEntry,
  packSignIn,
  parseAuthenticatorInput,
  type SealFor,
  type SignInSecret,
  sealVaultValue,
} from '@superseo/screens/sealing';
