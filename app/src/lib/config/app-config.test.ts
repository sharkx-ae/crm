import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The built app asks only for what it uses (M23-47): the stores ask for a reason for every permission. The app opens the
// photo library and nothing else of the phone's hardware: no camera, no microphone, no Face ID, no drawing over other apps.
type Plugin = string | [string, Record<string, unknown>];
const config = JSON.parse(readFileSync('app.json', 'utf8')).expo as {
  plugins: Plugin[];
  android: { blockedPermissions?: string[] };
};
const optionsOf = (name: string) => {
  const p = config.plugins.find((x) => (Array.isArray(x) ? x[0] : x) === name);
  return Array.isArray(p) ? p[1] : {};
};

describe('what the built app asks the phone for (M23-47)', () => {
  it('the photo picker asks for the photo library only', () => {
    const o = optionsOf('expo-image-picker');
    expect(typeof o.photosPermission).toBe('string');
    expect(o.cameraPermission).toBe(false);
    expect(o.microphonePermission).toBe(false);
  });

  it('the secure store does not ask for Face ID', () => {
    expect(optionsOf('expo-secure-store').faceIDPermission).toBe(false);
  });

  it('Android refuses the camera, the microphone and drawing over other apps that the packages add', () => {
    expect(config.android.blockedPermissions).toEqual(
      expect.arrayContaining([
        'android.permission.CAMERA',
        'android.permission.RECORD_AUDIO',
        'android.permission.SYSTEM_ALERT_WINDOW',
      ]),
    );
  });
});

describe('the system follows the app, not the phone (M24 S1)', () => {
  it('lets the app set the style, and starts Android in Light as the app does', () => {
    const { userInterfaceStyle, android } = config as typeof config & {
      userInterfaceStyle: string;
      android: { userInterfaceStyle?: string };
    };
    expect(userInterfaceStyle).toBe('automatic');
    expect(android.userInterfaceStyle).toBe('light');
  });
});
