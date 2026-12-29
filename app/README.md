# YAN CRM phone app

## Sign in against a local api

There is no demo sign-in. You sign in as a seeded person, with their email, the password and the emailed code.

### 1. Start the api

Needs Node 26.13.1 (`.nvmrc`), pnpm and Docker.

```bash
cd api
pnpm install
cp .env.example .env.local      # first time only
```

In `api/.env.local` set:

| Variable | Value |
|---|---|
| `APP_ENV` | `local` (as in the example) |
| `INTERNAL_API_TOKEN` | 32 or more random characters (`openssl rand -base64 32`), the same as in `web/.env.local` if you run the web |
| `SEED_PASSWORD` | the password you will type on the phone: 12 or more characters, with a letter and a digit |
| `RESEND_API_KEY` | **empty**. With a key, the api sends real emails and writes no file |

A variable already set in your shell wins over the file.

```bash
docker compose up -d            # Postgres on :5433
pnpm db:migrate
pnpm db:seed                    # refuses when client projects exist; --reset deletes all of them first
pnpm dev                        # api on :4000, all network interfaces
```

Never point `db:seed` at a real database.

### 2. Who can sign in

| Person | Email |
|---|---|
| Manager | `aisha.rahman@sharkx.ae` |
| Client user | `lina.haddad@sharkx.ae` |

The others are listed in `api/src/db/seed/data.ts`. The password is your `SEED_PASSWORD`. The seed makes no super admin: see `pnpm auth:seed-admin` in the root README.

### 3. Point the app at the api

Create `app/.env.local` (git ignores it) with the address **as the phone sees it**:

| Where the app runs | `EXPO_PUBLIC_API_URL` |
|---|---|
| A real phone on the same Wi-Fi | `http://<your computer's local network IP>:4000`, for example `http://192.168.1.20:4000` |
| Android emulator | `http://10.0.2.2:4000` |
| iOS simulator | `http://localhost:4000` |

```bash
cd app
pnpm install
pnpm start                      # then scan the QR code with Expo Go
```

- The Expo Go in the stores opens one Expo SDK version only, and this app uses **SDK 58**. Expo has announced that the stores move to SDK 59 in early January 2027. After that Expo Go calls this project incompatible. Then: Android phone on a USB cable, or an emulator, `pnpm android` installs the matching Expo Go (needs Android's `adb`); on a Mac, `pnpm ios` does the same for the simulator; for an iPhone see `eas go` on expo.dev/go.
- In Expo Go there are no push notifications, and platform sign-ins that return through a verified link do not come back to the app.
- `localhost` on a real phone means the phone itself, so it does not work there.
- Let port 4000 through your computer's firewall. To test the route, open `http://<IP>:4000/health` in the phone's browser.
- Stop and start `pnpm start` after you change `app/.env.local` (`pnpm start --clear` if the old address stays).
- Plain `http` works only in a development build (what `pnpm start` runs). A release build, including any build made by EAS from `eas.json`, refuses it and needs `https`.
- `EXPO_PUBLIC_WEB_URL` is optional. It is only for "Forgot password" and the privacy page.

### 4. Sign in

1. Type the email and the password.
2. Read the code. Without an email service the local api saves every email as a file in `api/.mail/`, and the code is in the newest one:

   ```bash
   cat "api/.mail/$(ls api/.mail | tail -1)"   # from the repository root
   ```

3. Type the 6 digits. A code lasts 10 minutes. With "Trust this device" on, this phone is not asked again for 30 days.

## Checks

```bash
cd app && pnpm verify            # types, lint (with check-no-demo), tests, brand
```

`scripts/check-no-demo.mjs` fails on demo words in `src` and `messages`, on imports of test code, and on a placeholder or an `http://` address in the store profiles of `eas.json`.
