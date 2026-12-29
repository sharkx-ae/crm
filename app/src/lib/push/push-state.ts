// The Expo push token this phone registered, kept in memory only (the api holds the record; the phone re-registers at
// each launch). Sign-out reads it to remove the registration before the session ends, so a signed-out phone is never
// pushed to. It is emptied however the session ends, so the next person does not see push as on (M23-09). Memory only:
// nothing about notifications is written to the device.
let token: string | null = null;
let emptied = 0;
export const pushState = {
  get: () => token,
  set: (t: string | null) => {
    token = t;
    if (t === null) emptied += 1;
  },
  /** Taken before a registration starts, and given back to `setSince`. */
  mark: () => emptied,
  /** A registration that finishes after the session ended is not kept. */
  setSince: (mark: number, t: string) => {
    if (mark === emptied) token = t;
  },
};
