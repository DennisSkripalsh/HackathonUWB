/**
 * Navigation type maps. Keep in sync with the navigator definitions.
 */

export type RootStackParamList = {
  Auth: undefined;
  Main: undefined;
  IncomingCall: undefined;
  InCall: undefined;
  ArchiveDetail: { id: string };
};

export type MainTabParamList = {
  Home: undefined;
  Archives: undefined;
  Settings: undefined;
};
