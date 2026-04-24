import notifee, { AndroidImportance } from '@notifee/react-native';

let hasNotifiedForCurrentCall = false;

export const notificationService = {
  async init(): Promise<void> {
    await notifee.requestPermission();
  },

  resetForNewCall(): void {
    hasNotifiedForCurrentCall = false;
  },

  async notifyAIDetected(score: number): Promise<void> {
    if (hasNotifiedForCurrentCall) {
      return;
    }
    hasNotifiedForCurrentCall = true;

    await notifee.displayNotification({
      title: 'AI Voice Detected',
      body: `Caller may be AI-generated (score: ${score})`,
      ios: {
        sound: 'default',
        interruptionLevel: 'timeSensitive',
      },
      android: {
        channelId: await notifee.createChannel({
          id: 'ai-detection',
          name: 'AI Detection Alerts',
          importance: AndroidImportance.HIGH,
        }),
        sound: 'default',
      },
    });
  },
};
