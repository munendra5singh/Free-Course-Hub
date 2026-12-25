import { db, auth } from "./firebase-config.js";
import {
  collection,
  collectionGroup,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  getDoc,
  getDocs,
  writeBatch,
  serverTimestamp,
  Timestamp
} from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";

const remoteSnapshotState = {
  coursesMap: {},
  categoriesList: [],
  contactCards: null,
  siteSettings: null,
  siteSettingsDraft: null,
  ready: {
    courses: false,
    categories: false,
    config: false
  }
};

// IndexedDB cache for public non-sensitive catalog & settings (Courses, Categories, Site Settings)
const IDB_NAME = "fch-offline-db";
const IDB_STORE = "public_cache";

function openOfflineDB() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const dbInst = req.result;
      if (!dbInst.objectStoreNames.contains(IDB_STORE)) {
        dbInst.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function writeOfflinePublicCache(key, value) {
  try {
    const idb = await openOfflineDB();
    const tx = idb.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(value, key);
  } catch (e) {}
}

async function readOfflinePublicCache(key) {
  try {
    const idb = await openOfflineDB();
    return await new Promise((resolve) => {
      const tx = idb.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
}

async function hydrateFromOfflineCache() {
  const [courses, categories, settings] = await Promise.all([
    readOfflinePublicCache("coursesMap"),
    readOfflinePublicCache("categoriesList"),
    readOfflinePublicCache("siteSettings")
  ]);
  let changed = false;
  if (courses && Object.keys(remoteSnapshotState.coursesMap).length === 0) {
    remoteSnapshotState.coursesMap = courses;
    remoteSnapshotState.ready.courses = true;
    changed = true;
  }
  if (Array.isArray(categories) && remoteSnapshotState.categoriesList.length === 0) {
    remoteSnapshotState.categoriesList = categories;
    remoteSnapshotState.ready.categories = true;
    changed = true;
  }
  if (settings && !remoteSnapshotState.siteSettings) {
    remoteSnapshotState.siteSettings = settings;
    remoteSnapshotState.ready.config = true;
    changed = true;
  }
  if (changed) {
    pushStateToYouTubeHelper();
  }
}

hydrateFromOfflineCache();

function applyPublishedSiteSettings() {
  const path = String(window.location.pathname || "").toLowerCase();
  if (path.includes("admin-dashboard") || path.includes("admin-login")) return;
  if (typeof window.FreeCourseYouTube === "undefined" || typeof window.FreeCourseYouTube.getSiteSettings !== "function") {
    return;
  }
  const s = window.FreeCourseYouTube.getSiteSettings();

  // 1. Appearance: Primary Color, Font Family, Default Theme
  let styleEl = document.getElementById("fchDynamicSiteStyles");
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "fchDynamicSiteStyles";
    document.head.appendChild(styleEl);
  }

  const fontMap = {
    system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    inter: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    poppins: '"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    roboto: '"Roboto", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  };
  const chosenFont = fontMap[s.fontFamily] || fontMap.system;

  styleEl.textContent = `
    :root {
      ${s.primaryColor ? `--brand: ${s.primaryColor};` : ""}
    }
    body {
      font-family: ${chosenFont};
    }
    ${s.primaryColor ? `.course-btn, .hero-pill-btn { background: ${s.primaryColor}; }` : ""}
  `;

  if (s.defaultTheme === "dark") {
    try {
      if (!localStorage.getItem("siteTheme")) {
        document.body.classList.add("dark-mode");
      }
    } catch (e) {}
  }

  // 2. Website Name & Logo
  if (s.siteTitle || s.logoUrl) {
    document.querySelectorAll(".navbar .logo, .site-footer .footer-logo").forEach((logoEl) => {
      const iconOrImg = logoEl.querySelector("i, img");
      if (s.logoUrl) {
        const img = document.createElement("img");
        img.src = s.logoUrl;
        img.alt = s.siteTitle || "FreeCourseHub";
        img.style.cssText = "width:28px; height:28px; border-radius:7px; object-fit:contain; vertical-align:middle; margin-right:6px;";
        if (iconOrImg) iconOrImg.replaceWith(img);
        else logoEl.prepend(img);
      }
      if (s.siteTitle) {
        const nodes = Array.from(logoEl.childNodes).filter((n) => n.nodeType === 3 && n.textContent.trim());
        if (nodes.length > 0) nodes[nodes.length - 1].textContent = " " + s.siteTitle;
      }
    });
  }

  // 3. Homepage Hero
  const heroH1 = document.querySelector(".hero h1, .hero-section h1, .hero-content h1");
  const heroP = document.querySelector(".hero p, .hero-section p, .hero-content p");
  const heroBtn = document.querySelector(".hero .hero-pill-btn, .hero-section .hero-pill-btn");
  const heroImg = document.querySelector(".hero-right-img-box img");
  if (heroH1 && s.heroHeading) heroH1.textContent = s.heroHeading;
  if (heroP && s.heroSubheading) heroP.textContent = s.heroSubheading;
  if (heroBtn && s.heroPrimaryBtnText) heroBtn.textContent = s.heroPrimaryBtnText;
  if (heroImg && s.heroImage) heroImg.src = s.heroImage;

  // 4. Universal Navigation Menu (Labels, Visibility & Order across Desktop, Tablet & Mobile)
  if (Array.isArray(s.navItems) && s.navItems.length > 0) {
    if (typeof window.FCHNavigation !== "undefined") {
      if (typeof window.FCHNavigation.cacheNavItems === "function") {
        window.FCHNavigation.cacheNavItems(s.navItems);
      }
      if (typeof window.FCHNavigation.render === "function") {
        window.FCHNavigation.render(s.navItems);
      }
    }
  }

  // 5. General Settings (Title on Home, Description, Copyright)
  if (s.seoTitle && (path.endsWith("/") || path.endsWith("/index.html"))) {
    document.title = s.seoTitle;
  }
  if (s.tagline) {
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute("content", s.tagline);
  }
  if (s.copyrightText) {
    const copyEl = document.querySelector(".footer-bottom-disclaimer");
    if (copyEl) {
      const p = copyEl.querySelector("p") || copyEl;
      if (p) p.textContent = s.copyrightText;
    }
  }
}

function pushStateToYouTubeHelper() {
  if (typeof window.FreeCourseYouTube === "undefined" || typeof window.FreeCourseYouTube.setRemoteState !== "function") {
    return;
  }
  window.FreeCourseYouTube.setRemoteState({
    coursesMap: remoteSnapshotState.coursesMap,
    categoriesList: remoteSnapshotState.categoriesList,
    contactCards: remoteSnapshotState.contactCards,
    siteSettings: remoteSnapshotState.siteSettings
  });
  if (Object.keys(remoteSnapshotState.coursesMap).length > 0) {
    writeOfflinePublicCache("coursesMap", remoteSnapshotState.coursesMap);
  }
  if (remoteSnapshotState.categoriesList.length > 0) {
    writeOfflinePublicCache("categoriesList", remoteSnapshotState.categoriesList);
  }
  if (remoteSnapshotState.siteSettings) {
    writeOfflinePublicCache("siteSettings", remoteSnapshotState.siteSettings);
  }
  applyPublishedSiteSettings();
}

// 1. Real-Time Firestore Listeners (Centralized Catalog & Config)
onSnapshot(
  collection(db, "courses"),
  (snapshot) => {
    const map = {};
    snapshot.forEach((docSnap) => {
      map[docSnap.id] = Object.assign({ id: docSnap.id }, docSnap.data());
    });
    remoteSnapshotState.coursesMap = map;
    remoteSnapshotState.ready.courses = true;
    pushStateToYouTubeHelper();
  },
  (err) => {
    console.warn("Firestore courses sync warning:", err && err.code ? err.code : err);
  }
);

onSnapshot(
  collection(db, "categories"),
  (snapshot) => {
    const list = [];
    snapshot.forEach((docSnap) => {
      list.push(Object.assign({ id: docSnap.id }, docSnap.data()));
    });
    remoteSnapshotState.categoriesList = list;
    remoteSnapshotState.ready.categories = true;
    pushStateToYouTubeHelper();
  },
  (err) => {
    console.warn("Firestore categories sync warning:", err && err.code ? err.code : err);
  }
);

onSnapshot(
  doc(db, "site_config", "main"),
  (docSnap) => {
    if (docSnap.exists()) {
      const data = docSnap.data() || {};
      if (Array.isArray(data.contactCards)) {
        remoteSnapshotState.contactCards = data.contactCards;
      }
      if (data.siteSettings && typeof data.siteSettings === "object") {
        remoteSnapshotState.siteSettings = data.siteSettings;
      }
      remoteSnapshotState.siteSettingsDraft = (data.siteSettingsDraft && typeof data.siteSettingsDraft === "object")
        ? data.siteSettingsDraft
        : null;
    }
    remoteSnapshotState.ready.config = true;
    pushStateToYouTubeHelper();
  },
  (err) => {
    console.warn("Firestore site_config sync warning:", err && err.code ? err.code : err);
  }
);

// Ensure state is pushed if youtube-player.js loaded slightly after
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", pushStateToYouTubeHelper);
}

// 2. Public Contact Message Submission
window.FCHPublicContact = {
  async submitMessage({ name, email, subject, message }) {
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim();
    const cleanSubject = String(subject || "").trim();
    const cleanMessage = String(message || "").trim();

    if (!cleanName || !cleanEmail || !cleanMessage) {
      throw new Error("Please fill in your name, email, and message.");
    }

    const docRef = await addDoc(collection(db, "contact_messages"), {
      name: cleanName,
      email: cleanEmail,
      subject: cleanSubject || "General Inquiry",
      message: cleanMessage,
      status: "unread",
      createdAt: serverTimestamp(),
      createdAtIso: new Date().toISOString()
    });
    return docRef.id;
  }
};

// 3. Client-Side Image Validation & Compression
async function compressImageFile(file, maxWidth = 960, quality = 0.82) {
  if (!file || !file.type || !file.type.startsWith("image/")) {
    throw new Error("Please select a valid image file (JPG, PNG, WebP, or GIF).");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Image file is too large. Maximum allowed size is 10 MB.");
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid or corrupted image file."));
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);

        const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
        const dataUrl = canvas.toDataURL(mime, quality);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("Image compression failed."));
              return;
            }
            resolve({ blob, dataUrl, width, height, mime });
          },
          mime,
          quality
        );
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function requireAdminUser() {
  if (!auth.currentUser) {
    throw new Error("Administrator authentication required.");
  }
  return auth.currentUser;
}

async function logActivity(action, target, details) {
  try {
    const user = auth.currentUser;
    await addDoc(collection(db, "admin_logs"), {
      action: String(action || "Update"),
      target: String(target || ""),
      details: String(details || ""),
      adminEmail: user ? (user.email || "admin") : "admin",
      timestamp: serverTimestamp(),
      timestampIso: new Date().toISOString()
    });
  } catch (err) {
    console.warn("Admin activity log skipped:", err && err.code ? err.code : err);
  }
}

// 4. Centralized Admin Database & Storage API
window.FCHAdminDB = {
  getRemoteSnapshotState: () => remoteSnapshotState,
  compressImageFile,
  logActivity,

  async uploadImage(file, folder = "thumbnails", prefix = "img", onProgress = null) {
    const user = requireAdminUser();
    if (!file) throw new Error("No image file selected.");

    const ALLOWED_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
    const rawType = String(file.type || "").toLowerCase();
    if (!ALLOWED_TYPES.has(rawType)) {
      throw new Error("Invalid file type. Only JPG, JPEG, PNG, and WEBP images are allowed.");
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error("File is too large. Maximum allowed image size is 5 MB.");
    }

    const ALLOWED_FOLDERS = new Set(["thumbnails", "categories", "banners", "logos"]);
    const normalizedFolder = folder === "branding"
      ? (String(prefix || "").toLowerCase().includes("logo") ? "logos" : "banners")
      : String(folder || "thumbnails").toLowerCase();
    if (!ALLOWED_FOLDERS.has(normalizedFolder)) {
      throw new Error("Unsupported image upload folder.");
    }

    if (typeof onProgress === "function") onProgress("Validating & optimizing image...");
    const compressed = await compressImageFile(file, 1280, 0.85);
    const uploadMime = rawType === "image/webp" ? "image/webp" : compressed.mime;
    let base64Payload = "";
    if (rawType === "image/webp" || file.size <= 350 * 1024) {
      base64Payload = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Unable to read image file."));
        reader.readAsDataURL(file);
      });
    } else {
      base64Payload = compressed.dataUrl;
    }

    const cfg = window.FCH_PUSH_CONFIG || {};
    const remoteSettings = remoteSnapshotState.siteSettings || {};
    const workerBase = String(remoteSettings.pushWorkerUrl || cfg.workerUrl || "").trim().replace(/\/+$/, "");
    if (!workerBase || workerBase.includes("YOUR_SUBDOMAIN")) {
      throw new Error("GitHub upload backend (Cloudflare Worker) is not configured in push-config.js.");
    }

    if (typeof onProgress === "function") onProgress("Uploading to GitHub repository...");
    const idToken = await user.getIdToken();
    const res = await fetch(`${workerBase}/api/admin/upload-image`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        folder: normalizedFolder,
        prefix: String(prefix || "img").replace(/[^a-zA-Z0-9_-]/g, "_"),
        contentType: rawType === "image/webp" ? "image/webp" : uploadMime,
        base64: base64Payload
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok || !data.url) {
      throw new Error(data.error || `Upload failed (${res.status}).`);
    }

    if (typeof onProgress === "function") onProgress("Uploaded to GitHub.");
    return { url: data.url, path: data.path, via: "github" };
  },

  async deleteStorageImageByUrl() {
    // Preserved as a safe no-op: legacy images and GitHub repo assets are never deleted destructively
    return;
  },

  async saveCourse(courseObj, isNew = false) {
    requireAdminUser();
    const id = courseObj.id || "course-" + Date.now();
    const nowIso = new Date().toISOString();
    const payload = Object.assign({}, courseObj, {
      id,
      deleted: false,
      visible: courseObj.visible !== false,
      featured: Boolean(courseObj.featured),
      order: typeof courseObj.order === "number" ? courseObj.order : 0,
      updatedAt: serverTimestamp(),
      updatedAtIso: nowIso
    });
    if (isNew || !payload.createdAtIso) {
      payload.createdAt = serverTimestamp();
      payload.createdAtIso = nowIso;
    }

    await setDoc(doc(db, "courses", id), payload, { merge: true });
    await logActivity(isNew ? "Created Course" : "Updated Course", payload.name || id, "Category: " + (Array.isArray(payload.category) ? payload.category.join(", ") : payload.category));
    return payload;
  },

  async updateCourseFields(courseId, fields, courseNameForLog = "") {
    requireAdminUser();
    if (!courseId) throw new Error("Course ID is required.");
    const payload = Object.assign({}, fields, {
      id: courseId,
      updatedAt: serverTimestamp(),
      updatedAtIso: new Date().toISOString()
    });
    await setDoc(doc(db, "courses", courseId), payload, { merge: true });
    await logActivity("Updated Course", courseNameForLog || courseId, Object.keys(fields).join(", "));
  },

  async deleteCourse(courseId, isBaseCourse, courseNameForLog = "") {
    requireAdminUser();
    if (!courseId) throw new Error("Course ID is required.");
    if (isBaseCourse) {
      await setDoc(
        doc(db, "courses", courseId),
        {
          id: courseId,
          deleted: true,
          updatedAt: serverTimestamp(),
          updatedAtIso: new Date().toISOString()
        },
        { merge: true }
      );
    } else {
      await deleteDoc(doc(db, "courses", courseId));
    }
    await logActivity("Deleted Course", courseNameForLog || courseId, isBaseCourse ? "Archived base course" : "Removed course document");
  },

  async reorderCourses(orderedCoursePairs) {
    requireAdminUser();
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    orderedCoursePairs.forEach((item, idx) => {
      const refDoc = doc(db, "courses", item.id);
      batch.set(
        refDoc,
        Object.assign({}, item.baseFields || {}, {
          id: item.id,
          order: idx,
          updatedAt: serverTimestamp(),
          updatedAtIso: nowIso
        }),
        { merge: true }
      );
    });
    await batch.commit();
    await logActivity("Reordered Courses", orderedCoursePairs.length + " courses", "Updated catalog display order");
  },

  async ensureDefaultOtherCategory() {
    requireAdminUser();
    if (!remoteSnapshotState.ready.categories) return;
    const exists = remoteSnapshotState.categoriesList.some(
      (c) => c.id === "other" || String(c.name || "").trim().toLowerCase() === "other"
    );
    if (exists) return;
    await setDoc(
      doc(db, "categories", "other"),
      {
        id: "other",
        name: "Other",
        icon: "fas fa-folder-open",
        image: "",
        order: 9999,
        visible: true,
        isDefault: true,
        deleted: false,
        updatedAt: serverTimestamp(),
        updatedAtIso: new Date().toISOString()
      },
      { merge: true }
    );
  },

  async saveCategory(catObj, isNew = false) {
    requireAdminUser();
    const cleanName = String(catObj.name || "").trim();
    if (!cleanName) throw new Error("Category name is required.");
    const isOther = cleanName.toLowerCase() === "other";
    const id = isOther
      ? "other"
      : (catObj.id || cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || ("cat-" + Date.now()));
    const payload = {
      id,
      name: isOther ? "Other" : cleanName,
      icon: catObj.icon || (isOther ? "fas fa-folder-open" : "fas fa-folder"),
      image: catObj.image || "",
      order: typeof catObj.order === "number" ? catObj.order : (isOther ? 9999 : 0),
      visible: catObj.visible !== false,
      isDefault: isOther,
      deleted: false,
      updatedAt: serverTimestamp(),
      updatedAtIso: new Date().toISOString()
    };
    await setDoc(doc(db, "categories", id), payload, { merge: true });
    await logActivity(isNew ? "Created Category" : "Updated Category", cleanName, "");
    return payload;
  },

  async updateCategoryAndCourses(catId, oldName, updatedCat, affectedCourses) {
    requireAdminUser();
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    const id = catId || updatedCat.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    batch.set(
      doc(db, "categories", id),
      {
        id,
        name: updatedCat.name,
        icon: updatedCat.icon || "fas fa-folder",
        image: updatedCat.image || "",
        order: typeof updatedCat.order === "number" ? updatedCat.order : 0,
        visible: updatedCat.visible !== false,
        deleted: false,
        updatedAt: serverTimestamp(),
        updatedAtIso: nowIso
      },
      { merge: true }
    );

    if (oldName && oldName !== updatedCat.name && Array.isArray(affectedCourses)) {
      affectedCourses.forEach((course) => {
        const cid = course.id || course.name;
        const cats = Array.isArray(course.category) ? course.category.slice() : [course.category];
        const nextCats = cats.map((item) => (item === oldName ? updatedCat.name : item));
        batch.set(
          doc(db, "courses", cid),
          Object.assign({}, course, {
            id: cid,
            category: Array.isArray(course.category) ? nextCats : nextCats[0],
            updatedAt: serverTimestamp(),
            updatedAtIso: nowIso
          }),
          { merge: true }
        );
      });
    }

    await batch.commit();
    await logActivity("Updated Category", updatedCat.name, oldName !== updatedCat.name ? `Renamed from "${oldName}"` : "Updated metadata");
  },

  async deleteCategorySafe(catId, catName, reassignToName, affectedCourses) {
    requireAdminUser();
    if (catId === "other" || String(catName || "").trim().toLowerCase() === "other") {
      throw new Error("The default \"Other\" category cannot be deleted.");
    }
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();

    if (Array.isArray(affectedCourses) && affectedCourses.length > 0) {
      if (!reassignToName) {
        throw new Error("Please select a target category to reassign existing courses before deleting.");
      }
      affectedCourses.forEach((course) => {
        const cid = course.id || course.name;
        const cats = Array.isArray(course.category) ? course.category.slice() : [course.category];
        const nextCats = cats.map((item) => (item === catName ? reassignToName : item));
        batch.set(
          doc(db, "courses", cid),
          Object.assign({}, course, {
            id: cid,
            category: Array.isArray(course.category) ? nextCats : nextCats[0],
            updatedAt: serverTimestamp(),
            updatedAtIso: nowIso
          }),
          { merge: true }
        );
      });
    }

    if (catId) {
      batch.set(
        doc(db, "categories", catId),
        { id: catId, name: catName, deleted: true, updatedAt: serverTimestamp() },
        { merge: true }
      );
    }

    await batch.commit();
    await logActivity("Deleted Category", catName, reassignToName ? `Reassigned courses to "${reassignToName}"` : "No courses affected");
  },

  async reorderCategories(orderedCats) {
    requireAdminUser();
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    orderedCats.forEach((cat, idx) => {
      const id = cat.id || cat.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      batch.set(
        doc(db, "categories", id),
        {
          id,
          name: cat.name,
          icon: cat.icon || "fas fa-folder",
          image: cat.image || "",
          visible: cat.visible !== false,
          order: idx,
          deleted: false,
          updatedAt: serverTimestamp(),
          updatedAtIso: nowIso
        },
        { merge: true }
      );
    });
    await batch.commit();
    await logActivity("Reordered Categories", orderedCats.length + " categories", "Updated category order");
  },

  async saveContactCards(cards) {
    requireAdminUser();
    await setDoc(
      doc(db, "site_config", "main"),
      {
        contactCards: cards,
        updatedAt: serverTimestamp(),
        updatedAtIso: new Date().toISOString()
      },
      { merge: true }
    );
    await logActivity("Updated Contact Cards", "Public Contact Grid", "Saved contact card visibility and links");
  },

  async saveSettingsDraft(draft) {
    requireAdminUser();
    await setDoc(
      doc(db, "site_config", "main"),
      {
        siteSettingsDraft: draft,
        updatedAt: serverTimestamp(),
        updatedAtIso: new Date().toISOString()
      },
      { merge: true }
    );
    await logActivity("Saved Settings Draft", draft.siteTitle || "Website Settings", "Saved draft to Firestore");
  },

  async clearSettingsDraft() {
    requireAdminUser();
    await setDoc(
      doc(db, "site_config", "main"),
      {
        siteSettingsDraft: null,
        updatedAt: serverTimestamp(),
        updatedAtIso: new Date().toISOString()
      },
      { merge: true }
    );
  },

  async saveSiteSettings(settings) {
    requireAdminUser();
    await setDoc(
      doc(db, "site_config", "main"),
      {
        siteSettings: settings,
        siteSettingsDraft: null,
        updatedAt: serverTimestamp(),
        updatedAtIso: new Date().toISOString()
      },
      { merge: true }
    );
    await logActivity("Published Site Settings", settings.siteTitle || "Website Config", "Published settings to live website");
  },

  subscribeContactMessages(callback) {
    return onSnapshot(
      query(collection(db, "contact_messages"), orderBy("createdAt", "desc")),
      (snapshot) => {
        const list = [];
        snapshot.forEach((docSnap) => {
          list.push(Object.assign({ id: docSnap.id }, docSnap.data()));
        });
        callback(list, null);
      },
      (err) => {
        callback([], err);
      }
    );
  },

  async markMessageStatus(msgId, status) {
    requireAdminUser();
    await updateDoc(doc(db, "contact_messages", msgId), {
      status: status === "read" ? "read" : "unread",
      updatedAt: serverTimestamp()
    });
    await logActivity("Updated Message", msgId, "Marked as " + status);
  },

  async deleteContactMessage(msgId) {
    requireAdminUser();
    await deleteDoc(doc(db, "contact_messages", msgId));
    await logActivity("Deleted Message", msgId, "Removed contact message");
  },

  subscribeAdminLogs(callback) {
    return onSnapshot(
      query(collection(db, "admin_logs"), orderBy("timestamp", "desc"), limit(20)),
      (snapshot) => {
        const list = [];
        snapshot.forEach((docSnap) => {
          list.push(Object.assign({ id: docSnap.id }, docSnap.data()));
        });
        callback(list, null);
      },
      (err) => {
        callback([], err);
      }
    );
  },

  subscribeNotificationEvents(callback) {
    return onSnapshot(
      query(collection(db, "notificationEvents"), orderBy("updatedAt", "desc"), limit(25)),
      (snapshot) => {
        const list = [];
        snapshot.forEach((docSnap) => {
          list.push(Object.assign({ id: docSnap.id }, docSnap.data()));
        });
        callback(list, null);
      },
      (err) => {
        callback([], err);
      }
    );
  },

  async countEligiblePushTokens() {
    requireAdminUser();
    try {
      const snap = await getDocs(query(collectionGroup(db, "pushTokens"), where("active", "==", true)));
      return { count: snap.size, indexError: null };
    } catch (err) {
      console.warn("Eligible Push Devices query failed (Firestore Collection Group index on pushTokens.active may be required):", err);
      const isIndexErr = String((err && (err.code || err.message)) || "").toLowerCase().includes("failed-precondition") ||
        String((err && err.message) || "").toLowerCase().includes("index");
      return {
        count: 0,
        indexError: isIndexErr ? (err.message || "Firestore Collection Group index required for pushTokens (active).") : (err && err.message ? err.message : "Query failed")
      };
    }
  },

  subscribeAnnouncements(callback) {
    return onSnapshot(
      query(collection(db, "announcements"), orderBy("updatedAt", "desc")),
      (snapshot) => {
        const list = [];
        snapshot.forEach((docSnap) => {
          list.push(Object.assign({ id: docSnap.id }, docSnap.data()));
        });
        callback(list, null);
      },
      (err) => {
        callback([], err);
      }
    );
  },

  async saveAnnouncement(announcementId, data) {
    const user = requireAdminUser();
    const cleanTitle = String(data.title || "").trim().slice(0, 200);
    if (!cleanTitle) throw new Error("Announcement title is required.");
    const cleanDesc = String(data.description || "").trim().slice(0, 2000);
    const validStatuses = ["draft", "published", "scheduled", "expired"];
    const validStyles = ["popup", "bar", "banner"];
    const status = validStatuses.includes(data.status) ? data.status : "draft";
    const displayStyle = validStyles.includes(data.displayStyle) ? data.displayStyle : "bar";

    const toTimestamp = (iso) => {
      if (!iso) return null;
      const ms = Date.parse(iso);
      return Number.isNaN(ms) ? null : Timestamp.fromMillis(ms);
    };

    const id = announcementId || `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const payload = {
      id,
      title: cleanTitle,
      description: cleanDesc,
      imageUrl: String(data.imageUrl || "").trim(),
      type: String(data.type || "Website Update").trim(),
      displayStyle,
      buttonText: String(data.buttonText || "").trim().slice(0, 80),
      buttonUrl: String(data.buttonUrl || "").trim().slice(0, 500),
      backgroundColor: String(data.backgroundColor || "#4f46e5").trim(),
      textColor: String(data.textColor || "#ffffff").trim(),
      status,
      startAt: toTimestamp(data.startAtIso),
      startAtIso: data.startAtIso ? String(data.startAtIso) : "",
      expiresAt: toTimestamp(data.expiresAtIso),
      expiresAtIso: data.expiresAtIso ? String(data.expiresAtIso) : "",
      updatedAt: serverTimestamp(),
      updatedAtIso: new Date().toISOString()
    };
    if (!announcementId) {
      payload.createdAt = serverTimestamp();
      payload.createdAtIso = new Date().toISOString();
      payload.createdBy = user.email || user.uid;
    }

    await setDoc(doc(db, "announcements", id), payload, { merge: true });
    await logActivity(announcementId ? "Updated Announcement" : "Created Announcement", cleanTitle, `${status} (${displayStyle})`);
    return id;
  },

  async updateAnnouncementStatus(announcementId, status) {
    requireAdminUser();
    const validStatuses = ["draft", "published", "scheduled", "expired"];
    if (!validStatuses.includes(status)) throw new Error("Invalid announcement status.");
    await updateDoc(doc(db, "announcements", announcementId), {
      status,
      updatedAt: serverTimestamp(),
      updatedAtIso: new Date().toISOString()
    });
    await logActivity("Announcement Status", announcementId, `Set status to ${status}`);
  },

  async deleteAnnouncement(announcementId, title = "") {
    requireAdminUser();
    await deleteDoc(doc(db, "announcements", announcementId));
    await logActivity("Deleted Announcement", title || announcementId, "Removed announcement");
  },

  subscribeFeedback(callback) {
    return onSnapshot(
      query(collection(db, "feedback"), orderBy("createdAt", "desc")),
      (snapshot) => {
        const list = [];
        snapshot.forEach((docSnap) => {
          list.push(Object.assign({ id: docSnap.id }, docSnap.data()));
        });
        callback(list, null);
      },
      (err) => {
        callback([], err);
      }
    );
  },

  async updateFeedbackStatus(feedbackId, status) {
    requireAdminUser();
    const clean = status === "read" ? "read" : "unread";
    await updateDoc(doc(db, "feedback", feedbackId), {
      status: clean,
      updatedAt: serverTimestamp()
    });
    await logActivity("Feedback Status", feedbackId, `Marked as ${clean}`);
  },

  async deleteFeedback(feedbackId) {
    requireAdminUser();
    await deleteDoc(doc(db, "feedback", feedbackId));
    await logActivity("Deleted Feedback", feedbackId, "Removed visitor feedback");
  },

  async createCourseInAppNotification(course) {
    requireAdminUser();
    const courseId = String((course && (course.id || course.name)) || "").trim();
    if (!courseId) return null;
    const eventId = "evt-" + courseId;
    const notifRef = doc(db, "notifications", eventId);
    const existing = await getDoc(notifRef);
    if (existing.exists()) {
      return { created: false, eventId };
    }
    const thumb = typeof FreeCourseYouTube !== "undefined"
      ? FreeCourseYouTube.resolveCourseThumbnail(course)
      : (course.img || "./preview.png");
    const nowIso = new Date().toISOString();
    await setDoc(notifRef, {
      notificationId: eventId,
      eventId,
      courseId,
      title: "New Course Available! 🎓",
      body: `${course.name || courseId} is now live on FreeCourseHub. Start learning now!`,
      thumbnail: thumb,
      targetUrl: "./sections/course-player.html?id=" + encodeURIComponent(courseId),
      createdAt: serverTimestamp(),
      createdAtIso: nowIso
    });
    return { created: true, eventId };
  },

  async recordNotificationEvent(eventId, data) {
    requireAdminUser();
    const nowIso = new Date().toISOString();
    await setDoc(doc(db, "notificationEvents", eventId), {
      eventId,
      courseId: String(data.courseId || "test"),
      title: String(data.title || "Notification"),
      sentCount: Number(data.sentCount || 0),
      failedCount: Number(data.failedCount || 0),
      invalidTokensCount: Number(data.invalidTokensCount || 0),
      status: String(data.status || "completed"),
      updatedAt: serverTimestamp(),
      updatedAtIso: nowIso
    }, { merge: true });
  }
};
