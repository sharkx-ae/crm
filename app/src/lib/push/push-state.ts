// The Expo push token this phone registered, kept in memory only (the api holds the record; the phone re-registers at
// each launch). Sign-out reads it to remove the registration before the session ends, so a signed-out phone is never
// pushed to. Memory only: nothing about notifications is written to the device.
let token: string | null = null;
export const pushState = {
  get: () => token,
  set: (t: string | null) => {
    token = t;
  },
};
