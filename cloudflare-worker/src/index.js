/**
 * FreeCourseHub — Cloudflare Worker Push Notification Backend (Free Plan Compatible)
 * Uses Firebase OAuth2 (RS256 JWT via Web Crypto) + FCM HTTP v1 API + Firestore REST API.
 *
 * Required Cloudflare Secrets (`wrangler secret put ...`):
 *   - FIREBASE_PROJECT_ID
 *   - FIREBASE_CLIENT_EMAIL
 *   - FIREBASE_PRIVATE_KEY
 *   - ADMIN_SECRET
 * Optional env var:
 *   - ALLOWED_ORIGIN (e.g. "https://freecoursehub.xyz")
 */

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPES = [
  "https://www.googleapis.com/auth/firebase.messaging",
  "https://www.googleapis.com/auth/datastore"
].join(" ");

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  let allowOrigin = origin || "*";
  if (env.ALLOWED_ORIGIN) {
    const allowedList = String(env.ALLOWED_ORIGIN)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowedList.includes("*")) {
      allowOrigin = "*";
    } else if (origin && allowedList.includes(origin)) {
      allowOrigin = origin;
    } else if (allowedList.length > 0) {
      allowOrigin = allowedList[0];
    }
  }
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Secret",
    "Vary": "Origin"
  };
}

function jsonResponse(data, status, request, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign({ "Content-Type": "application/json" }, corsHeaders(request, env))
  });
}

function base64UrlEncode(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToArrayBuffer(pem) {
  const cleaned = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  const buf = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    buf[i] = binary.charCodeAt(i);
  }
  return buf.buffer;
}

async function getGoogleAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: env.FIREBASE_CLIENT_EMAIL,
      scope: SCOPES,
      aud: GOOGLE_TOKEN_URL,
      iat: now,
      exp: now + 3600
    })
  );
  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(env.FIREBASE_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput));
  const jwt = `${signingInput}.${base64UrlEncode(sig)}`;

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(jwt)}`
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error("Failed to obtain Google OAuth2 token: " + (data.error_description || data.error || res.status));
  }
  return data.access_token;
}

function constantTimeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function verifyAdminRequest(request, env) {
  const secretHeader = request.headers.get("X-Admin-Secret") || "";
  if (env.ADMIN_SECRET && constantTimeEqual(secretHeader, env.ADMIN_SECRET)) {
    return true;
  }
  return false;
}

const uploadRateMap = new Map();
function checkUploadRateLimit(key) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxReqs = 30;
  const entry = uploadRateMap.get(key) || [];
  const recent = entry.filter((t) => now - t < windowMs);
  if (recent.length >= maxReqs) {
    uploadRateMap.set(key, recent);
    return false;
  }
  recent.push(now);
  uploadRateMap.set(key, recent);
  return true;
}

function base64UrlDecodeToBytes(str) {
  if (typeof str !== "string" || !str || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error("Invalid base64url segment");
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

let cachedGoogleJwks = null;
let cachedJwksExpiresAt = 0;
async function getGoogleJwks() {
  if (cachedGoogleJwks && Date.now() < cachedJwksExpiresAt) {
    return cachedGoogleJwks;
  }
  const res = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  if (!res.ok) throw new Error("Failed to fetch Google JWK certs");
  const data = await res.json();
  cachedGoogleJwks = data.keys || [];
  cachedJwksExpiresAt = Date.now() + 3600 * 1000;
  return cachedGoogleJwks;
}

async function verifyFirebaseAdminBearer(request, env, accessToken) {
  try {
    const authHeader = request.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return null;
    const jwt = authHeader.slice(7).trim();
    const parts = jwt.split(".");
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;

    const header = JSON.parse(new TextDecoder().decode(base64UrlDecodeToBytes(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecodeToBytes(parts[1])));
    if (
      !header || typeof header !== "object" || Array.isArray(header) ||
      !payload || typeof payload !== "object" || Array.isArray(payload)
    ) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      header.alg !== "RS256" ||
      typeof header.kid !== "string" || !header.kid ||
      payload.aud !== env.FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}` ||
      typeof payload.sub !== "string" || !payload.sub ||
      typeof payload.exp !== "number" ||
      payload.exp <= nowSec
    ) {
      return null;
    }

    const jwks = await getGoogleJwks();
    const jwk = jwks.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sigBytes = base64UrlDecodeToBytes(parts[2]);
    const signingBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const validSig = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, sigBytes, signingBytes);
    if (!validSig) return null;

    if (payload.admin === true || payload.role === "admin") {
      return { uid: payload.sub };
    }
    const adminDoc = await firestoreGetDoc(env.FIREBASE_PROJECT_ID, accessToken, `admins/${payload.sub}`);
    if (
      adminDoc &&
      adminDoc.fields &&
      adminDoc.fields.active?.booleanValue === true &&
      adminDoc.fields.role?.stringValue === "admin"
    ) {
      return { uid: payload.sub };
    }
    return null;
  } catch (e) {
    return null;
  }
}

async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input || ""));
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function signProof(env, subject) {
  const secret = env.FOLLOWER_HMAC_SECRET || env.ADMIN_SECRET;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(subject || "")));
  return base64UrlEncode(sig);
}

async function verifyProof(env, subject, proof) {
  if (!subject || !proof) return false;
  const expected = await signProof(env, subject);
  return constantTimeEqual(String(proof), expected);
}

async function firestoreGetDoc(projectId, accessToken, docPath) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${docPath}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Firestore GET error: " + res.status);
  return res.json();
}

async function firestoreSetDoc(projectId, accessToken, docPath, fields) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${docPath}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ fields })
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error("Firestore PATCH error: " + res.status + " " + txt);
  }
  return res.json();
}

async function queryActivePushTokens(projectId, accessToken, batchSize, cursorDocName) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;
  const structuredQuery = {
    from: [{ collectionId: "pushTokens", allDescendants: true }],
    where: {
      fieldFilter: {
        field: { fieldPath: "active" },
        op: "EQUAL",
        value: { booleanValue: true }
      }
    },
    orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
    limit: batchSize
  };
  if (cursorDocName) {
    structuredQuery.startAt = {
      values: [{ referenceValue: cursorDocName }],
      before: false
    };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ structuredQuery })
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error("Firestore query failed: " + res.status + " " + txt);
  }
  const rows = await res.json();
  const docs = [];
  for (const row of rows) {
    if (row.document && row.document.fields && row.document.fields.token) {
      const docName = row.document.name;
      const parts = docName.split("/");
      const usersIdx = parts.lastIndexOf("users");
      const parsedUid = usersIdx >= 0 && parts[usersIdx + 1] ? parts[usersIdx + 1] : "";
      docs.push({
        docName,
        userId: row.document.fields.userId?.stringValue || parsedUid,
        followerKey: row.document.fields.followerKey?.stringValue || "",
        unfollowed: row.document.fields.unfollowed?.booleanValue === true,
        token: row.document.fields.token.stringValue
      });
    }
  }
  return docs;
}

async function getActiveFollowerSets(projectId, accessToken) {
  const docs = await firestoreListCollection(projectId, accessToken, "community_followers", 300);
  const activeFollowerUserIds = new Set();
  const activeFollowerKeys = new Set();
  for (const d of docs) {
    const f = d.fields || {};
    if (f.active?.booleanValue === false) continue;
    const key = f.followerKey?.stringValue || d.name.split("/").pop();
    if (key) activeFollowerKeys.add(key);
    const phone = String(f.phone?.stringValue || "").replace(/[^a-zA-Z0-9_-]/g, "");
    if (phone) activeFollowerUserIds.add("follower_" + phone);
  }
  return { activeFollowerUserIds, activeFollowerKeys };
}

async function sendFcmV1Message(projectId, accessToken, token, payload) {
  const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  const body = {
    message: {
      token,
      data: {
        title: String(payload.title || "New Course Available! 🎓"),
        body: String(payload.body || "A new course has been published on FreeCourseHub."),
        thumbnail: String(payload.thumbnail || ""),
        targetUrl: String(payload.targetUrl || "./sections/Courses.html"),
        courseId: String(payload.courseId || ""),
        eventId: String(payload.eventId || "")
      },
      webpush: {
        fcm_options: {
          link: String(payload.targetUrl || "./sections/Courses.html")
        }
      }
    }
  };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (res.ok) {
    return { ok: true };
  }
  const errData = await res.json().catch(() => ({}));
  const errMsg = JSON.stringify(errData);
  const isInvalid =
    errMsg.includes("UNREGISTERED") ||
    errMsg.includes("INVALID_ARGUMENT") ||
    res.status === 404;
  return { ok: false, invalid: isInvalid, status: res.status, error: errMsg };
}

async function deactivateInvalidToken(accessToken, fullDocName) {
  const url = `https://firestore.googleapis.com/v1/${fullDocName}?updateMask.fieldPaths=active&updateMask.fieldPaths=invalidatedAt`;
  await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      fields: {
        active: { booleanValue: false },
        invalidatedAt: { stringValue: new Date().toISOString() }
      }
    })
  }).catch(() => {});
}

async function firestoreListCollection(projectId, accessToken, collectionId, pageSize = 300) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionId}?pageSize=${pageSize}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Firestore LIST ${collectionId} error: ${res.status}`);
  const data = await res.json();
  return Array.isArray(data.documents) ? data.documents : [];
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    const url = new URL(request.url);
    const isPublicMembersGet = request.method === "GET" && url.pathname.endsWith("/api/community/public-members");
    if (request.method !== "POST" && !isPublicMembersGet) {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405, request, env);
    }

    if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY || !env.ADMIN_SECRET) {
      return jsonResponse({ ok: false, error: "Worker secrets are not configured." }, 500, request, env);
    }

    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};

    try {
      const accessToken = await getGoogleAccessToken(env);

      // --- PUBLIC NON-PII COMMUNITY MEMBERS LIST (Only explicitly public records; never assumes consent on private/legacy collections) ---
      if (isPublicMembersGet) {
        const pubDocs = await firestoreListCollection(env.FIREBASE_PROJECT_ID, accessToken, "community_public", 300).catch(() => []);
        const byKey = new Map();
        let duplicateCount = 0;

        for (const d of pubDocs) {
          const f = d.fields || {};
          const key = d.name ? d.name.split("/").pop() : (f.followerKey?.stringValue || "");
          const isActive = f.active?.booleanValue !== false;
          // If a publicConsent field is present and explicitly false, respect opt-out
          const optedOut = f.publicConsent?.booleanValue === false;
          if (!key || !isActive || optedOut) continue;

          const name = String(f.name?.stringValue || "").trim().toUpperCase();
          if (!name) continue;
          const updatedAtMs = Date.parse(f.updatedAt?.timestampValue || "") || 0;
          if (byKey.has(key)) {
            duplicateCount++;
          } else {
            byKey.set(key, { name, gender: f.gender?.stringValue === "female" ? "female" : "male", updatedAtMs });
          }
        }

        const members = Array.from(byKey.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        return new Response(
          JSON.stringify({ ok: true, count: members.length, duplicateCount, members }),
          {
            status: 200,
            headers: Object.assign(
              { "Content-Type": "application/json", "Cache-Control": "public, max-age=30" },
              corsHeaders(request, env)
            )
          }
        );
      }

      // --- PUBLIC / VERIFIED FOLLOWER & PUSH ENDPOINTS (Spark-Plan-Compatible Trusted Backend) ---
      if (url.pathname.endsWith("/api/community/follow")) {
        const name = String(body.name || "").trim().toUpperCase().slice(0, 80);
        const phone = String(body.phone || "").trim();
        const gender = body.gender === "female" ? "female" : "male";
        if (!name || !/^[0-9]{10}$/.test(phone)) {
          return jsonResponse({ ok: false, error: "Valid name and 10-digit phone are required." }, 400, request, env);
        }

        const hex = await sha256Hex("fch_follower_v1:" + phone);
        const followerKey = "f_" + hex.slice(0, 24);
        const existing = await firestoreGetDoc(env.FIREBASE_PROJECT_ID, accessToken, `community_followers/${followerKey}`);

        if (existing && existing.fields) {
          const isActive = existing.fields.active?.booleanValue !== false;
          const validOwner = await verifyProof(env, followerKey, body.followerProof);
          if (isActive && !validOwner) {
            return jsonResponse({ ok: false, duplicate: true, error: "This phone number is already registered." }, 409, request, env);
          }
        }

        const nowIso = new Date().toISOString();
        await firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `community_followers/${followerKey}`, {
          followerKey: { stringValue: followerKey },
          name: { stringValue: name },
          phone: { stringValue: phone },
          gender: { stringValue: gender },
          active: { booleanValue: true },
          createdAt: { timestampValue: existing?.fields?.createdAt?.timestampValue || nowIso },
          updatedAt: { timestampValue: nowIso }
        });
        await firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `community_public/${followerKey}`, {
          followerKey: { stringValue: followerKey },
          name: { stringValue: name },
          gender: { stringValue: gender },
          active: { booleanValue: true },
          updatedAt: { timestampValue: nowIso }
        });

        const followerProof = await signProof(env, followerKey);
        return jsonResponse({ ok: true, followerKey, followerProof }, 200, request, env);
      }

      if (url.pathname.endsWith("/api/community/unfollow")) {
        const followerKey = String(body.followerKey || "").trim();
        const followerProof = String(body.followerProof || "").trim();
        if (!(await verifyProof(env, followerKey, followerProof))) {
          return jsonResponse({ ok: false, error: "Invalid follower ownership proof." }, 403, request, env);
        }
        const existing = await firestoreGetDoc(env.FIREBASE_PROJECT_ID, accessToken, `community_followers/${followerKey}`);
        if (!existing || !existing.fields) {
          return jsonResponse({ ok: false, error: "Follower record not found." }, 404, request, env);
        }
        const nowIso = new Date().toISOString();
        await firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `community_followers/${followerKey}`, {
          ...existing.fields,
          active: { booleanValue: false },
          updatedAt: { timestampValue: nowIso }
        });
        const pubExisting = await firestoreGetDoc(env.FIREBASE_PROJECT_ID, accessToken, `community_public/${followerKey}`);
        if (pubExisting && pubExisting.fields) {
          await firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `community_public/${followerKey}`, {
            ...pubExisting.fields,
            active: { booleanValue: false },
            updatedAt: { timestampValue: nowIso }
          });
        }
        const phone = String(existing.fields.phone?.stringValue || "").replace(/[^a-zA-Z0-9_-]/g, "");
        const candidateUserIds = Array.from(
          new Set([
            phone ? `follower_${phone}` : "",
            `follower_${followerKey}`
          ].filter(Boolean))
        );
        await Promise.all(
          candidateUserIds.map(async (uid) => {
            const tokDocs = await firestoreListCollection(env.FIREBASE_PROJECT_ID, accessToken, `users/${uid}/pushTokens`, 50).catch(() => []);
            await Promise.all(
              tokDocs.map((td) =>
                firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `users/${uid}/pushTokens/${td.name.split("/").pop()}`, {
                  ...(td.fields || {}),
                  active: { booleanValue: false },
                  unfollowed: { booleanValue: true },
                  updatedAt: { timestampValue: nowIso }
                }).catch(() => {})
              )
            );
          })
        );
        return jsonResponse({ ok: true, followerKey }, 200, request, env);
      }

      if (url.pathname.endsWith("/api/push/register")) {
        const token = String(body.token || "").trim();
        const tokenId = String(body.tokenId || "").trim();
        const followerKey = String(body.followerKey || "").trim();
        const followerProof = String(body.followerProof || "").trim();

        if (!token || !tokenId || !/^[a-zA-Z0-9_-]{8,128}$/.test(tokenId)) {
          return jsonResponse({ ok: false, error: "Invalid push token payload." }, 400, request, env);
        }
        if (!followerKey || !followerProof || !(await verifyProof(env, followerKey, followerProof))) {
          return jsonResponse({ ok: false, error: "Please follow the community first to enable push notifications." }, 403, request, env);
        }

        const existingFollower = await firestoreGetDoc(env.FIREBASE_PROJECT_ID, accessToken, `community_followers/${followerKey}`);
        if (!existingFollower || !existingFollower.fields || existingFollower.fields.active?.booleanValue === false) {
          return jsonResponse({ ok: false, error: "Only active followers can register for push notifications." }, 403, request, env);
        }

        const phone = String(existingFollower.fields.phone?.stringValue || "").replace(/[^a-zA-Z0-9_-]/g, "");
        const canonicalUserId = phone ? `follower_${phone}` : `follower_${followerKey}`;
        const existingTok = await firestoreGetDoc(env.FIREBASE_PROJECT_ID, accessToken, `users/${canonicalUserId}/pushTokens/${tokenId}`);

        const nowIso = new Date().toISOString();
        const tokenFields = {
          token: { stringValue: token },
          tokenId: { stringValue: tokenId },
          userId: { stringValue: canonicalUserId },
          followerKey: { stringValue: followerKey },
          active: { booleanValue: true },
          unfollowed: { booleanValue: false },
          platform: { stringValue: String(body.platform || "web").slice(0, 60) },
          updatedAt: { timestampValue: nowIso },
          createdAt: { timestampValue: existingTok?.fields?.createdAt?.timestampValue || nowIso }
        };
        await firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `users/${canonicalUserId}/pushTokens/${tokenId}`, tokenFields);
        const subscriberProof = await signProof(env, canonicalUserId);
        return jsonResponse({ ok: true, userId: canonicalUserId, tokenId, followerKey, subscriberProof }, 200, request, env);
      }

      if (url.pathname.endsWith("/api/push/unregister")) {
        const userId = String(body.userId || "").trim();
        const tokenId = String(body.tokenId || "").trim();
        const subscriberProof = String(body.subscriberProof || "").trim();
        const followerKey = String(body.followerKey || "").trim();
        const followerProof = String(body.followerProof || "").trim();

        const validSub = userId && subscriberProof && (await verifyProof(env, userId, subscriberProof));
        let validFollower = false;
        if (!validSub && followerKey && followerProof && (await verifyProof(env, followerKey, followerProof))) {
          const existingFollower = await firestoreGetDoc(env.FIREBASE_PROJECT_ID, accessToken, `community_followers/${followerKey}`);
          const phone = String(existingFollower?.fields?.phone?.stringValue || "").replace(/[^a-zA-Z0-9_-]/g, "");
          if (userId === `follower_${followerKey}` || (phone && userId === `follower_${phone}`)) {
            validFollower = true;
          }
        }
        if (!validSub && !validFollower) {
          return jsonResponse({ ok: false, error: "Invalid subscriber ownership proof." }, 403, request, env);
        }
        const existingTok = await firestoreGetDoc(env.FIREBASE_PROJECT_ID, accessToken, `users/${userId}/pushTokens/${tokenId}`);
        if (existingTok && existingTok.fields) {
          await firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `users/${userId}/pushTokens/${tokenId}`, {
            ...existingTok.fields,
            active: { booleanValue: false },
            unfollowed: { booleanValue: true },
            updatedAt: { timestampValue: new Date().toISOString() }
          });
        }
        return jsonResponse({ ok: true }, 200, request, env);
      }

      // --- ADMIN-ONLY GITHUB IMAGE UPLOAD ENDPOINT (Spark Plan Free Storage) ---
      if (url.pathname.endsWith("/api/admin/upload-image")) {
        const verifiedAdmin = await verifyFirebaseAdminBearer(request, env, accessToken);
        if (!verifiedAdmin && !verifyAdminRequest(request, env)) {
          return jsonResponse({ ok: false, error: "Unauthorized administrator upload request." }, 401, request, env);
        }

        const rateKey = (verifiedAdmin && verifiedAdmin.uid) || request.headers.get("CF-Connecting-IP") || "admin";
        if (!checkUploadRateLimit(rateKey)) {
          return jsonResponse({ ok: false, error: "Rate limit exceeded. Please wait a minute before uploading more images." }, 429, request, env);
        }

        if (!env.GITHUB_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO) {
          return jsonResponse({ ok: false, error: "GitHub storage secrets (GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO) are not configured." }, 500, request, env);
        }

        const FOLDER_MAP = {
          thumbnails: "assets/thumbnails",
          categories: "assets/categories",
          banners: "assets/banners",
          logos: "assets/logos"
        };
        const folderKey = String(body.folder || "").trim().toLowerCase();
        const targetDir = FOLDER_MAP[folderKey];
        if (!targetDir) {
          return jsonResponse({ ok: false, error: "Invalid upload folder." }, 400, request, env);
        }

        const MIME_EXT = {
          "image/jpeg": "jpg",
          "image/jpg": "jpg",
          "image/png": "png",
          "image/webp": "webp"
        };
        const contentType = String(body.contentType || "").trim().toLowerCase();
        const ext = MIME_EXT[contentType];
        if (!ext) {
          return jsonResponse({ ok: false, error: "Unsupported image format. Allowed: JPG, JPEG, PNG, WEBP." }, 400, request, env);
        }

        const base64Clean = String(body.base64 || "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
        if (!base64Clean || !/^[A-Za-z0-9+/=]+$/.test(base64Clean)) {
          return jsonResponse({ ok: false, error: "Invalid base64 image payload." }, 400, request, env);
        }
        const approxBytes = Math.floor((base64Clean.length * 3) / 4);
        if (approxBytes > 5 * 1024 * 1024) {
          return jsonResponse({ ok: false, error: "Image exceeds maximum 5 MB limit." }, 400, request, env);
        }

        const safePrefix = String(body.prefix || "img").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "img";
        const randBytes = new Uint8Array(4);
        crypto.getRandomValues(randBytes);
        const randHex = Array.from(randBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
        const fileName = `${safePrefix}-${Date.now()}-${randHex}.${ext}`;
        const repoPath = `${targetDir}/${fileName}`;
        const branch = env.GITHUB_BRANCH || "main";

        const ghUrl = `https://api.github.com/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}/contents/${repoPath}`;
        const ghRes = await fetch(ghUrl, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            "User-Agent": "FreeCourseHub-Cloudflare-Worker",
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            message: `Upload ${repoPath} via FreeCourseHub Admin`,
            content: base64Clean,
            branch
          })
        });
        const ghData = await ghRes.json().catch(() => ({}));
        if (!ghRes.ok) {
          return jsonResponse({ ok: false, error: ghData.message || `GitHub API error (${ghRes.status})` }, 502, request, env);
        }

        const publicBase = (env.PUBLIC_BASE_URL || `https://raw.githubusercontent.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/${branch}`).replace(/\/+$/, "");
        return jsonResponse({
          ok: true,
          url: `${publicBase}/${repoPath}`,
          path: repoPath,
          via: "github"
        }, 200, request, env);
      }

      // --- ADMIN-ONLY ENDPOINTS BELOW ---
      const verifiedAdmin = await verifyFirebaseAdminBearer(request, env, accessToken);
      if (!verifiedAdmin && !verifyAdminRequest(request, env)) {
        return jsonResponse({ ok: false, error: "Unauthorized administrator request." }, 401, request, env);
      }

      // 1. Manual Test Notification (Admin's own device token only)
      if (url.pathname.endsWith("/send-test-notification")) {
        const adminToken = String(body.adminToken || "").trim();
        if (!adminToken) {
          return jsonResponse({ ok: false, error: "adminToken is required for test notification." }, 400, request, env);
        }
        const testEventId = "test-" + Date.now();
        const nowIso = new Date().toISOString();
        const res = await sendFcmV1Message(env.FIREBASE_PROJECT_ID, accessToken, adminToken, {
          title: body.title || "FreeCourseHub Test Notification 🔔",
          body: body.body || "Push notifications are working on your device!",
          thumbnail: body.thumbnail || "./preview.png",
          targetUrl: body.targetUrl || "./sections/Courses.html",
          courseId: "test",
          eventId: testEventId
        });

        await firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `notificationEvents/${testEventId}`, {
          eventId: { stringValue: testEventId },
          courseId: { stringValue: "test" },
          title: { stringValue: String(body.title || "Test Notification (Admin Device)") },
          sentCount: { integerValue: res.ok ? "1" : "0" },
          failedCount: { integerValue: res.ok ? "0" : "1" },
          invalidTokensCount: { integerValue: res.invalid ? "1" : "0" },
          status: { stringValue: "completed" },
          updatedAt: { timestampValue: nowIso },
          updatedAtIso: { stringValue: nowIso }
        }).catch(() => {});

        return jsonResponse({ ...res, eventId: testEventId }, res.ok ? 200 : 400, request, env);
      }

      // 2. Course Publish Push Notification (Paginated Free-Plan-Safe Batching)
      const eventId = String(body.eventId || "").trim();
      const courseId = String(body.courseId || "").trim();
      if (!eventId || !courseId) {
        return jsonResponse({ ok: false, error: "eventId and courseId are required." }, 400, request, env);
      }

      const cursor = body.cursor ? String(body.cursor) : null;
      const batchSize = Math.min(20, Math.max(1, Number(body.batchSize || 20)));

      // Prevent duplicate notification on initial batch
      if (!cursor) {
        const existingEvent = await firestoreGetDoc(env.FIREBASE_PROJECT_ID, accessToken, `notificationEvents/${eventId}`);
        if (existingEvent && existingEvent.fields && existingEvent.fields.status?.stringValue === "completed") {
          return jsonResponse({ ok: true, duplicate: true, eventId, sent: 0, failed: 0, invalidTokens: 0, hasMore: false }, 200, request, env);
        }

        // Record notification for the website Notification Center
        await firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `notifications/${eventId}`, {
          notificationId: { stringValue: eventId },
          eventId: { stringValue: eventId },
          courseId: { stringValue: courseId },
          title: { stringValue: String(body.title || "New Course Available! 🎓") },
          body: { stringValue: String(body.body || "A new course has been published on FreeCourseHub.") },
          thumbnail: { stringValue: String(body.thumbnail || "") },
          targetUrl: { stringValue: String(body.targetUrl || "./sections/Courses.html") },
          createdAt: { timestampValue: new Date().toISOString() },
          createdAtIso: { stringValue: new Date().toISOString() }
        });
      }

      const rawTokenDocs = await queryActivePushTokens(env.FIREBASE_PROJECT_ID, accessToken, batchSize, cursor);
      const targetAudience = String(body.targetAudience || "all").trim().toLowerCase();
      let candidateDocs = rawTokenDocs.filter((item) => !item.unfollowed);

      if (targetAudience === "followers") {
        const { activeFollowerUserIds, activeFollowerKeys } = await getActiveFollowerSets(env.FIREBASE_PROJECT_ID, accessToken);
        candidateDocs = candidateDocs.filter(
          (item) =>
            activeFollowerUserIds.has(item.userId) ||
            (item.followerKey && activeFollowerKeys.has(item.followerKey))
        );
      }

      // Deduplicate by token string so the same device never gets duplicate pushes
      const seenTokens = new Set();
      const tokenDocs = [];
      for (const item of candidateDocs) {
        if (item.token && !seenTokens.has(item.token)) {
          seenTokens.add(item.token);
          tokenDocs.push(item);
        }
      }

      let sent = 0;
      let failed = 0;
      let invalidTokens = 0;

      const results = await Promise.all(
        tokenDocs.map((item) => sendFcmV1Message(env.FIREBASE_PROJECT_ID, accessToken, item.token, body))
      );

      const cleanupPromises = [];
      results.forEach((res, idx) => {
        if (res.ok) {
          sent += 1;
        } else {
          failed += 1;
          if (res.invalid) {
            invalidTokens += 1;
            cleanupPromises.push(deactivateInvalidToken(accessToken, tokenDocs[idx].docName));
          }
        }
      });
      await Promise.all(cleanupPromises);

      const hasMore = rawTokenDocs.length === batchSize;
      const nextCursor = hasMore ? rawTokenDocs[rawTokenDocs.length - 1].docName : null;

      await firestoreSetDoc(env.FIREBASE_PROJECT_ID, accessToken, `notificationEvents/${eventId}`, {
        eventId: { stringValue: eventId },
        courseId: { stringValue: courseId },
        targetAudience: { stringValue: targetAudience },
        title: { stringValue: String(body.title || "") },
        sentCount: { integerValue: String(Number(body.prevSent || 0) + sent) },
        failedCount: { integerValue: String(Number(body.prevFailed || 0) + failed) },
        invalidTokensCount: { integerValue: String(Number(body.prevInvalid || 0) + invalidTokens) },
        status: { stringValue: hasMore ? "processing" : "completed" },
        updatedAt: { timestampValue: new Date().toISOString() },
        updatedAtIso: { stringValue: new Date().toISOString() }
      });

      return jsonResponse({
        ok: true,
        eventId,
        sent,
        failed,
        invalidTokens,
        hasMore,
        nextCursor
      }, 200, request, env);
    } catch (err) {
      return jsonResponse({ ok: false, error: err && err.message ? err.message : "Worker error" }, 500, request, env);
    }
  }
};
