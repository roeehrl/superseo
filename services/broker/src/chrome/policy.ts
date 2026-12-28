/**
 * What the browser itself forbids, whatever this program does: the first of the two walls around the
 * allow-list, and the locked browser of 24 section 10. It is a policy file that the page, the person in the
 * live view and the browser's own menus cannot change. Every session has its own.
 */

/** Chromium scans the list at each navigation and takes at most this many entries. */
const entriesMost = 1000;

/**
 * An entry of the allow-list as Chromium's filter reads it. There `site.com` means its subdomains too, and a dot
 * in front means the host alone, so what is narrower here stays narrower there.
 */
function filtersOf(host: string): string[] {
  const plain = host.trim().toLowerCase().replace(/\.$/, '');
  if (plain.startsWith('*.')) return [plain.slice(2)];
  const bare = plain.replace(/^www\./, '');
  return [`.${bare}`, `.www.${bare}`];
}

export function policyOf(allowList: readonly string[]): Readonly<Record<string, unknown>> {
  const allowed = [...new Set(allowList.flatMap(filtersOf))];
  if (allowed.length + 1 > entriesMost) throw new Error('The allow-list is longer than a browser takes');
  return {
    // `*` leaves the browser's own pages out, so they are named.
    URLBlocklist: [
      '*',
      'file://*',
      'chrome://*',
      'chrome-untrusted://*',
      'chrome-extension://*',
      'devtools://*',
      'view-source:*',
      'ftp://*',
      'javascript://*',
    ],
    URLAllowlist: [...allowed, 'about:blank'],

    // No downloads, no files of the machine, no printing, no extensions, no private windows, no developer tools.
    DeveloperToolsAvailability: 2,
    DownloadRestrictions: 3,
    AllowFileSelectionDialogs: false,
    PrintingEnabled: false,
    ExtensionInstallBlocklist: ['*'],
    ExtensionSettings: { '*': { installation_mode: 'blocked' } },
    IncognitoModeAvailability: 1,
    BrowserGuestModeEnabled: false,
    BrowserAddPersonEnabled: false,
    BookmarkBarEnabled: false,
    EditBookmarksEnabled: false,
    TaskManagerEndProcessEnabled: false,

    // It keeps the cookies of the site and nothing of its own.
    PasswordManagerEnabled: false,
    AutofillAddressEnabled: false,
    AutofillCreditCardEnabled: false,
    BrowserSignin: 0,
    SyncDisabled: true,
    MetricsReportingEnabled: false,
    TranslateEnabled: false,
    SearchSuggestEnabled: false,
    NetworkPredictionOptions: 2,
    SafeBrowsingExtendedReportingEnabled: false,
    BackgroundModeEnabled: false,
    ComponentUpdatesEnabled: false,
    PromotionalTabsEnabled: false,
    ShowHomeButton: false,
    HideWebStoreIcon: true,
    DefaultBrowserSettingEnabled: false,

    // A page is given nothing of the machine: 2 is "never, and do not ask".
    DefaultNotificationsSetting: 2,
    DefaultGeolocationSetting: 2,
    DefaultClipboardSetting: 2,
    DefaultSensorsSetting: 2,
    DefaultSerialGuardSetting: 2,
    DefaultWebUsbGuardSetting: 2,
    DefaultWebBluetoothGuardSetting: 2,
    DefaultWebHidGuardSetting: 2,
    DefaultFileSystemReadGuardSetting: 2,
    DefaultFileSystemWriteGuardSetting: 2,
    DefaultLocalFontsSetting: 2,
    DefaultWindowManagementSetting: 2,
    AudioCaptureAllowed: false,
    VideoCaptureAllowed: false,
    ScreenCaptureAllowed: false,
    EnableMediaRouter: false,
    ExternalProtocolDialogShowAlwaysOpenCheckbox: false,
    PaymentMethodQueryEnabled: false,

    // Every byte goes through the broker's proxy, which looks at each address (proxy.ts).
    WebRtcIPHandling: 'disable_non_proxied_udp',
    QuicAllowed: false,
    BuiltInDnsClientEnabled: false,
    DnsOverHttpsMode: 'off',
  };
}
