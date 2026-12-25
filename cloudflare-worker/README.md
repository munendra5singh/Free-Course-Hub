# FreeCourseHub Push Notification Worker (Cloudflare Free Plan)

This Cloudflare Worker sends browser push notifications via **Firebase Cloud Messaging (FCM) HTTP v1 API** without requiring Firebase Blaze Plan or Cloud Functions.

## Setup & Deployment

1. Install Wrangler CLI:
   ```bash
   npm install -g wrangler
   wrangler login
   ```
2. Set the required Cloudflare Secrets inside `cloudflare-worker/`:
   ```bash
   wrangler secret put FIREBASE_PROJECT_ID
   wrangler secret put FIREBASE_CLIENT_EMAIL
   wrangler secret put FIREBASE_PRIVATE_KEY
   wrangler secret put ADMIN_SECRET
   ```
3. Deploy:
   ```bash
   wrangler deploy
   ```
4. Copy the deployed Worker URL into `js_files/push-config.js` (or configure it in Admin Dashboard → Notifications).
