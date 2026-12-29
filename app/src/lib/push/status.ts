export type PushStatus = 'on' | 'off' | 'denied' | 'unavailable';

/** What the Notifications screen offers for each status: one main action, or none. */
export function actionFor(status: PushStatus): 'turnOn' | 'turnOff' | 'openSettings' | null {
  switch (status) {
    case 'on':
      return 'turnOff';
    case 'off':
      return 'turnOn';
    case 'denied':
      return 'openSettings';
    default:
      return null;
  }
}
