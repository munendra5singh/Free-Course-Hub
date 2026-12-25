# FreeCourseHub Browser Push Notification Setup Guide (100% Free Tier)

This guide explains how to configure **Firebase Cloud Messaging (FCM)** and deploy the **Cloudflare Worker** on the **Free Plan** (no Firebase Blaze Plan or Cloud Functions required).

---

## Step 1: Get Your Firebase VAPID Public Key
1. Open [Firebase Console](https://console.firebase.google.com/) and select your project (`freecoursehub-54e23`).
2. Go to **Project Settings** (gear icon) → **Cloud Messaging** tab.
3. Scroll to **Web configuration** → **Web Push certificates**.
4. Click **Generate key pair** (if none exists) and copy the **Key pair** string (this is your VAPID Public Key).
5. Open `js_files/push-config.js` and paste it into `vapidKey`:
   ```js
   vapidKey: "YOUR_COPIED_VAPID_PUBLIC_KEY"
   ```

## Step 2: Generate a Firebase Service Account (for Cloudflare Worker)
1. In Firebase Console, go to **Project Settings** → **Service accounts**.
2. Click **Generate new private key** → **Generate key** (downloads a `.json` file).
3. Keep this file **completely private** — NEVER commit it to GitHub or put it in frontend JS.
4. From that JSON file, note:
   - `project_id` → `FIREBASE_PROJECT_ID`
   - `client_email` → `FIREBASE_CLIENT_EMAIL`
   - `private_key` → `FIREBASE_PRIVATE_KEY`

## Step 3: Deploy the Cloudflare Worker (Free Plan)
1. Create a free Cloudflare account at [dash.cloudflare.com](https://dash.cloudflare.com/).
2. Install Wrangler CLI and log in:
   ```bash
   npm install -g wrangler
   wrangler login
   ```
3. Navigate to `cloudflare-worker/`:
   ```bash
   cd cloudflare-worker
   ```
4. Add the 4 required secrets (Wrangler encrypts them safely on Cloudflare):
   ```bash
   wrangler secret put FIREBASE_PROJECT_ID
   wrangler secret put FIREBASE_CLIENT_EMAIL
   wrangler secret put FIREBASE_PRIVATE_KEY
   wrangler secret put ADMIN_SECRET
   ```
   *(For `ADMIN_SECRET`, choose a strong random passphrase that only you know.)*
5. Deploy the Worker:
   ```bash
   wrangler deploy
   ```
6. Copy the deployed `https://freecoursehub-push-worker.<your-subdomain>.workers.dev` URL into `js_files/push-config.js` (`workerUrl`).

## Step 4: Deploy Updated Firestore Security Rules
1. In Firebase Console → **Firestore Database** → **Rules**, paste the contents of `firestore.rules` and click **Publish**.
2. Ensure your Firestore `categories` / `courses` / `pushTokens` indexes are active (if Firestore logs a link for a `collectionGroup("pushTokens")` index in the Worker logs, click it once to create the single-field index).

## Step 5: Test Push Notifications
1. Open `admin-dashboard.html` → **Notifications** tab.
2. Enter your Worker URL and `ADMIN_SECRET`.
3. Click **Register Admin Device**, allow browser notifications, and click **Send Test Notification**.
4. Create and publish a new course in **Manage Courses** → **Add New Course** to verify live follower delivery.

## iOS Safari Requirements
- Apple requires **iOS 16.4+** and the website must be **added to the Home Screen** (**Share → Add to Home Screen**) before Web Push notifications can be enabled. FreeCourseHub automatically displays this guidance to iOS visitors in the opt-in modal and `sections/notifications.html`.
