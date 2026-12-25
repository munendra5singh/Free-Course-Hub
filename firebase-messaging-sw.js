/* FreeCourseHub Unified Service Worker — PWA App Shell + FCM v9.22.0 */
importScripts("https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/9.22.0/firebase-messaging-compat.js");

const CACHE_STATIC = "fch-pwa-static-v9";
const CACHE_PAGES = "fch-pwa-pages-v9";
const CACHE_IMAGES = "fch-pwa-images-v9";
const ACTIVE_CACHES = new Set([CACHE_STATIC, CACHE_PAGES, CACHE_IMAGES]);
const MAX_IMAGE_ENTRIES = 80;

const APP_SHELL_PAGES = [
  "./",
  "./index.html",
  "./offline.html",
  "./sections/Courses.html",
  "./sections/course-player.html",
  "./sections/favorites.html",
  "./sections/about.html",
  "./sections/contact.html",
  "./sections/blog.html",
  "./sections/privacy-policy.html",
  "./sections/notifications.html",
  "./roadmap/dataaroadmap.html"
];

const APP_SHELL_STATIC = [
  "./manifest.webmanifest",
  "./favicon.png",
  "./image/logo2.png",
  "./image/ms-web-solutions-logo.jpg",
  "./image/icons/icon-192x192.png",
  "./image/icons/icon-512x512.png",
  "./image/icons/icon-maskable-512x512.png",
  "./image/icons/apple-touch-icon.png",
  "./css_files/style.css",
  "./css_files/footer.css",
  "./css_files/pwa.css",
  "./css_files/announcements.css",
  "./css_files/feedback.css",
  "./js_files/all_courses.js",
  "./js_files/youtube-player.js",
  "./js_files/theme.js",
  "./js_files/footer.js",
  "./js_files/analytics.js",
  "./js_files/navigation.js",
  "./js_files/pwa.js",
  "./js_files/firebase-config.js",
  "./js_files/site-sync.js",
  "./js_files/community.js",
  "./js_files/push-config.js",
  "./js_files/push-notifications.js",
  "./js_files/announcement-template.js",
  "./js_files/announcements.js",
  "./js_files/feedback.js"
];

const CACHEABLE_IMAGE_HOSTS = new Set([
  "i.ytimg.com",
  "img.youtube.com",
  "images.unsplash.com",
  "firebasestorage.googleapis.com"
]);

async function trimImageCache() {
  try {
    const cache = await caches.open(CACHE_IMAGES);
    const keys = await cache.keys();
    if (keys.length > MAX_IMAGE_ENTRIES) {
      const excess = keys.length - MAX_IMAGE_ENTRIES;
      await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
    }
  } catch (e) {}
}

function fetchWithTimeout(req, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Network timeout")), timeoutMs);
    fetch(req)
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(CACHE_PAGES).then((cache) =>
        Promise.allSettled(APP_SHELL_PAGES.map((url) => cache.add(new Request(url, { cache: "reload" }))))
      ),
      caches.open(CACHE_STATIC).then((cache) =>
        Promise.allSettled(APP_SHELL_STATIC.map((url) => cache.add(new Request(url, { cache: "reload" }))))
      )
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("fch-pwa-") && !ACTIVE_CACHES.has(key))
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (!req || req.method !== "GET") return;

  const url = new URL(req.url);
  const lowerPath = url.pathname.toLowerCase();

  // Never cache video streams, admin pages, SW itself, or auth/API endpoints
  if (
    lowerPath.includes("admin-login") ||
    lowerPath.includes("admin-dashboard") ||
    lowerPath.endsWith("firebase-messaging-sw.js") ||
    /\.(mp4|webm|m3u8|ts)(\?|$)/.test(lowerPath) ||
    url.hostname.includes("googlevideo.com") ||
    url.hostname.includes("youtube.com") ||
    url.hostname.includes("youtu.be")
  ) {
    return;
  }

  // Allow caching of same-origin resources OR verified external course thumbnail / font CDNs
  const isSameOrigin = url.origin === self.location.origin;
  const isCacheableExternalImg =
    !isSameOrigin &&
    (req.destination === "image" || CACHEABLE_IMAGE_HOSTS.has(url.hostname));
  const isCacheableFont =
    !isSameOrigin &&
    (url.hostname.includes("fonts.googleapis.com") ||
      url.hostname.includes("fonts.gstatic.com") ||
      url.hostname.includes("cdnjs.cloudflare.com"));

  if (!isSameOrigin && !isCacheableExternalImg && !isCacheableFont) {
    return;
  }

  // 1. HTML Navigation: Network First (6s timeout) -> Cached Page Fallback -> offline.html
  if (req.mode === "navigate" || (isSameOrigin && lowerPath.endsWith(".html"))) {
    event.respondWith(
      fetchWithTimeout(req, 6000)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_PAGES).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cachedPage =
            (await caches.match(req)) ||
            (await caches.match(req, { ignoreSearch: true }));
          if (cachedPage) return cachedPage;
          const offlineFallback = await caches.match("./offline.html");
          return offlineFallback || new Response("Offline", { status: 503, statusText: "Offline" });
        })
    );
    return;
  }

  // 2. Images & Course Thumbnails: Cache First + Background Update (with quota cap)
  if (req.destination === "image" || /\.(png|jpe?g|webp|gif|svg|ico)(\?|$)/.test(lowerPath) || isCacheableExternalImg) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const bgFetch = fetch(req)
          .then((response) => {
            if (response && (response.ok || response.type === "opaque")) {
              const copy = response.clone();
              caches.open(CACHE_IMAGES).then((cache) => {
                cache.put(req, copy).then(() => trimImageCache());
              }).catch(() => {});
            }
            return response;
          })
          .catch(() => null);

        return cached || bgFetch.then((res) => res || new Response("", { status: 503, statusText: "Offline" }));
      })
    );
    return;
  }

  // 3. Same-Origin JS/CSS Assets: Network First (4s timeout) -> Cached Fallback when offline
  if (isSameOrigin && /\.(js|css)(\?|$)/.test(lowerPath)) {
    event.respondWith(
      fetchWithTimeout(req, 4000)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_STATIC).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cachedAsset =
            (await caches.match(req, { ignoreSearch: false })) ||
            (await caches.match(req, { ignoreSearch: true }));
          return cachedAsset || new Response("", { status: 503, statusText: "Offline" });
        })
    );
    return;
  }

  // 4. Other Static Assets (Fonts, Webmanifest): Cache First + Background Update
  event.respondWith(
    caches.match(req, { ignoreSearch: false }).then(async (cached) => {
      const hit = cached || (await caches.match(req, { ignoreSearch: true }));
      const bgUpdate = fetch(req)
        .then((response) => {
          if (response && (response.ok || response.type === "opaque")) {
            const copy = response.clone();
            caches.open(CACHE_STATIC).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => null);

      return hit || bgUpdate.then((res) => res || new Response("", { status: 503, statusText: "Offline" }));
    })
  );
});

const firebaseConfig = {
  apiKey: "AIzaSyDOZL_CvNZBYPpgkfifVrBMT-ko-oDrV0w",
  authDomain: "freecoursehub-54e23.firebaseapp.com",
  projectId: "freecoursehub-54e23",
  storageBucket: "freecoursehub-54e23.firebasestorage.app",
  messagingSenderId: "305286620866",
  appId: "1:305286620866:web:6f31be8c246b64caa7fd5b"
};

firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

// Track recently shown eventIds to prevent duplicate notifications
const shownEventIds = new Set();

messaging.onBackgroundMessage((payload) => {
  const data = (payload && payload.data) || {};
  const notif = (payload && payload.notification) || {};

  const eventId = data.eventId || data.courseId || "";
  if (eventId && shownEventIds.has(eventId)) {
    return;
  }
  if (eventId) {
    shownEventIds.add(eventId);
    if (shownEventIds.size > 50) {
      const first = shownEventIds.values().next().value;
      shownEventIds.delete(first);
    }
  }

  const title = data.title || notif.title || "New Course Available! 🎓";
  const body = data.body || notif.body || "A new course has been published on FreeCourseHub. Start learning now!";
  const targetUrl = data.targetUrl || "./sections/Courses.html";
  const thumbnail = data.thumbnail || data.image || notif.image || "./preview.png";

  const options = {
    body: body,
    icon: "./favicon.png",
    badge: "./favicon.png",
    image: thumbnail,
    tag: eventId ? "fch-course-" + eventId : "fch-course-general",
    renotify: false,
    data: {
      url: targetUrl,
      courseId: data.courseId || "",
      eventId: eventId
    },
    actions: [
      { action: "open", title: "Start Learning" },
      { action: "dismiss", title: "Dismiss" }
    ]
  };

  return self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "dismiss") {
    return;
  }

  const rawUrl = (event.notification && event.notification.data && event.notification.data.url) || "./sections/Courses.html";
  const targetUrl = new URL(rawUrl, self.registration.scope).href;

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url === targetUrl && "focus" in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
