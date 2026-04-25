/**
 * Navigation type maps. Keep in sync with the navigator definitions.
 */

export type RootStackParamList = {
  Auth: undefined;
  Main: undefined;
  IncomingCall: undefined;
  InCall: undefined;
  ArchiveDetail: { id: string };
  // Archives subroutes (pushed from the hub)
  ArchiveCalls: undefined;
  ArchiveVideos: undefined;
  ArchiveImages: undefined;
  ArchiveWebsites: undefined;
  // Scan modal (presented from the center tab button)
  Scan: undefined;
};

export type MainTabParamList = {
  Home: undefined;
  Archives: undefined;
  /**
   * Scan is rendered as the elevated center button in the tab bar.
   * Tapping it doesn't switch tab — it opens the Scan modal in the
   * root stack. We still register it as a tab so the bar can show it
   * in its proper slot.
   */
  Scan: undefined;
  Safety: undefined;
  Settings: undefined;
};

export const TAB_ORDER: ReadonlyArray<keyof MainTabParamList> = [
  'Home',
  'Archives',
  'Scan',
  'Safety',
  'Settings',
] as const;
