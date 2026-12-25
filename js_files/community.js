import { db, auth } from './firebase-config.js';
import {
    doc,
    collection,
    setDoc,
    updateDoc,
    deleteDoc,
    getDoc,
    getDocs,
    onSnapshot,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";

/**
 * Verify whether the signed-in Firebase user is authorized to access Admin Panel.
 * Supports Firebase Custom Claims (admin / role) and Firestore admins/config docs.
 */
export async function verifyAdminAccess(user) {
    if (!user) {
        return { authorized: false, reason: "Authentication required." };
    }

    try {
        const tokenResult = await user.getIdTokenResult();
        const claims = (tokenResult && tokenResult.claims) || {};

        if (claims.admin === false || (claims.role && claims.role !== "admin")) {
            return { authorized: false, reason: "Access denied. This account does not have administrator privileges." };
        }
        if (claims.admin === true || claims.role === "admin") {
            return { authorized: true };
        }
    } catch (err) {
        console.warn("Unable to inspect Firebase token claims:", err);
    }

    // Check optional Firestore admin authorization records if present
    try {
        const adminDocSnap = await getDoc(doc(db, "admins", user.uid));
        if (adminDocSnap.exists()) {
            const data = adminDocSnap.data() || {};
            if (data.active === false || data.isAdmin === false || (data.role && data.role !== "admin")) {
                return { authorized: false, reason: "Access denied. This account is not an authorized administrator." };
            }
            return { authorized: true };
        }

        const configSnap = await getDoc(doc(db, "config", "admins"));
        if (configSnap.exists()) {
            const cfg = configSnap.data() || {};
            const allowedUids = Array.isArray(cfg.uids) ? cfg.uids : [];
            const allowedEmails = Array.isArray(cfg.emails)
                ? cfg.emails.map(e => String(e).toLowerCase())
                : [];
            const userEmail = String(user.email || "").toLowerCase();
            if (!allowedUids.includes(user.uid) && !allowedEmails.includes(userEmail)) {
                return { authorized: false, reason: "Access denied. This account is not authorized as an administrator." };
            }
            return { authorized: true };
        }
    } catch (err) {
        if (err && err.code === "permission-denied") {
            return { authorized: false, reason: "Access denied. This account is not an authorized administrator." };
        }
        console.warn("Firestore admin check skipped:", err && err.code ? err.code : err);
    }

    // Default-deny: never authorize when no admin claim or admin record exists
    return { authorized: false, reason: "Access denied. This account does not have administrator privileges." };
}

// Expose Firebase Auth helpers cleanly for Admin Panel (contact.html) and Admin Login
window.FCHFirebaseAuth = {
    getCurrentUser: () => auth.currentUser,
    signIn: (email, password) => signInWithEmailAndPassword(auth, email, password),
    signOut: () => signOut(auth),
    sendPasswordReset: (email) => sendPasswordResetEmail(auth, email),
    onAuthStateChanged: (cb) => onAuthStateChanged(auth, cb),
    verifyAdminAccess
};

const grid = document.getElementById('followerGrid');

// 20 Dummy Data
const dummyUsers = [
    {name:"RAHUL SHARMA", gender:"male"}, {name:"PRIYA VERMA", gender:"female"},
    {name:"AMIT KUMAR", gender:"male"}, {name:"NEHA SINGH", gender:"female"},
    {name:"VIKASH YADAV", gender:"male"}, {name:"POOJA GUPTA", gender:"female"},
    {name:"ROHIT MISHRA", gender:"male"}, {name:"ANJALI SHARMA", gender:"female"},
    {name:"SAURABH PATEL", gender:"male"}, {name:"KAVYA JAIN", gender:"female"},
    {name:"ABHISHEK TIWARI", gender:"male"}, {name:"SNEHA AGARWAL", gender:"female"},
    {name:"DEEPAK KUMAR", gender:"male"}, {name:"SHREYA SINGH", gender:"female"},
    {name:"NITIN CHAUHAN", gender:"male"}, {name:"MUSKAN VERMA", gender:"female"},
    {name:"ARJUN MEHTA", gender:"male"}, {name:"RIYA GUPTA", gender:"female"},
    {name:"MANISH RAJ", gender:"male"}, {name:"ADITI SHARMA", gender:"female"}
];

// Helper Function: Card banane ke liye
function createCard(name, gender) {
    const card = document.createElement('div');
    card.className = 'follower-card';
    const inner = document.createElement('div');
    inner.className = 'inner-box';
    inner.textContent = String(gender || "").toLowerCase() === "female" ? "👩‍💻" : "👨‍💻";
    const nameEl = document.createElement('div');
    nameEl.className = 'name-text';
    nameEl.textContent = String(name || "");
    card.append(inner, nameEl);
    return card;
}

async function hashPhoneToFollowerKey(phone) {
    const clean = String(phone || "").trim();
    try {
        if (window.crypto && window.crypto.subtle) {
            const bytes = new TextEncoder().encode("fch_follower_v1:" + clean);
            const buf = await window.crypto.subtle.digest("SHA-256", bytes);
            const hex = Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
            return "f_" + hex.slice(0, 24);
        }
    } catch (e) {}
    return "f_" + btoa(clean).replace(/[^a-zA-Z0-9]/g, "").slice(0, 24);
}

let realtimePublicFollowers = [];
let workerPublicFollowers = [];

function getWorkerBaseUrl() {
    try {
        const cfg = window.FCH_PUSH_CONFIG || {};
        const remote =
            typeof window.FreeCourseYouTube !== "undefined" &&
            typeof window.FreeCourseYouTube.getSiteSettings === "function"
                ? window.FreeCourseYouTube.getSiteSettings()
                : {};
        const raw = String((remote && remote.pushWorkerUrl) || cfg.workerUrl || "").trim().replace(/\/+$/, "");
        if (!raw || raw.includes("YOUR_SUBDOMAIN")) return "";
        return raw;
    } catch (e) {
        return "";
    }
}

function extractTimestampMs(val) {
    if (!val) return 0;
    if (typeof val === "number") return Number.isFinite(val) ? val : 0;
    if (typeof val.toMillis === "function") return val.toMillis();
    if (typeof val.seconds === "number") return val.seconds * 1000;
    const parsed = Date.parse(String(val));
    return Number.isNaN(parsed) ? 0 : parsed;
}

function updatePublicCommunityUI() {
    const firebaseById = new Map();

    // Prefer real-time Firestore community_public (keyed by unique docSnap.id so different
    // followers sharing the same name and gender are preserved). Fall back to Worker
    // non-PII list only when real-time snapshot has not returned any records.
    const sourceList = realtimePublicFollowers.length > 0 ? realtimePublicFollowers : workerPublicFollowers;
    sourceList.forEach((u, idx) => {
        if (!u || u.active === false) return;
        const cleanName = String(u.name || "").trim().toUpperCase();
        if (!cleanName) return;
        const gender = String(u.gender || "male").toLowerCase() === "female" ? "female" : "male";
        const uniqueKey = u.id ? String(u.id) : `fallback_${idx}`;
        const sortTs = extractTimestampMs(u.sortTs || u.updatedAt || u.createdAt);
        const existing = firebaseById.get(uniqueKey);
        if (!existing || sortTs > existing.sortTs) {
            firebaseById.set(uniqueKey, { name: cleanName, gender, sortTs });
        }
    });

    // Sort real Firebase followers newest-first (latest follower at the very top)
    const firebaseList = Array.from(firebaseById.values()).sort((a, b) => b.sortTs - a.sortTs);

    // Keep all 20 existing dummy/demo members strictly BELOW all real followers
    const dummyList = dummyUsers.map((u) => ({
        name: String(u.name || "").trim().toUpperCase(),
        gender: String(u.gender || "male").toLowerCase() === "female" ? "female" : "male"
    }));

    if (grid) {
        grid.innerHTML = "";
        firebaseList.forEach(user => grid.appendChild(createCard(user.name, user.gender)));
        dummyList.forEach(user => grid.appendChild(createCard(user.name, user.gender)));
    }

    const totalCount = firebaseList.length + dummyList.length;
    const memberCountEl = document.getElementById('memberCount');
    if (memberCountEl) memberCountEl.innerText = totalCount;

    document.querySelectorAll('.memberCount').forEach(el => {
        el.innerText = totalCount;
    });
}

async function fetchWorkerPublicMembers() {
    const workerBase = getWorkerBaseUrl();
    if (!workerBase) return;
    try {
        const res = await fetch(`${workerBase}/api/community/public-members`);
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (data && data.ok && Array.isArray(data.members)) {
            workerPublicFollowers = data.members.map(m => ({
                name: String((m && m.name) || "").trim().toUpperCase(),
                gender: (m && m.gender) === "female" ? "female" : "male",
                sortTs: Number((m && m.updatedAtMs) || 0),
                active: true
            })).filter(m => Boolean(m.name));
            updatePublicCommunityUI();
        }
    } catch (e) {}
}

// 1. FRONTEND: Public Non-PII Real-time Sync (community_public + Worker non-PII merged followers)
onSnapshot(collection(db, "community_public"), (snapshot) => {
    const publicFollowers = [];
    snapshot.forEach((docSnap) => {
        const d = docSnap.data() || {};
        if (d.active !== false) {
            publicFollowers.push({
                id: docSnap.id,
                name: d.name || "",
                gender: d.gender || "male",
                sortTs: extractTimestampMs(d.updatedAt || d.createdAt),
                active: true
            });
        }
    });
    realtimePublicFollowers = publicFollowers;
    updatePublicCommunityUI();
}, (error) => {
    console.warn("Firestore public community listener error:", error && error.code ? error.code : error);
    realtimePublicFollowers = [];
    updatePublicCommunityUI();
});

fetchWorkerPublicMembers();

// 2. ADMIN PANEL: Safe Migration & Merged Fetch (Private community_followers + Legacy community/members)
let legacyFollowersMigratedInSession = false;

window.migrateLegacyFollowersToSeparated = async function(force = false) {
    const report = { ok: false, legacyCount: 0, migrated: 0, syncedPublic: 0, verifiedCount: 0, errors: [] };
    if (legacyFollowersMigratedInSession && !force) {
        report.ok = true;
        return report;
    }
    try {
        const [privSnap, pubSnap, legacySnap] = await Promise.all([
            getDocs(collection(db, "community_followers")),
            getDocs(collection(db, "community_public")),
            getDoc(doc(db, "community", "members"))
        ]);

        const existingPrivKeys = new Set();
        const privActiveList = [];
        privSnap.forEach((docSnap) => {
            existingPrivKeys.add(docSnap.id);
            const d = docSnap.data() || {};
            if (d.active !== false) {
                privActiveList.push({
                    key: docSnap.id,
                    name: String(d.name || "").trim().toUpperCase(),
                    gender: d.gender === "female" ? "female" : "male"
                });
            }
        });

        const existingPubKeys = new Set();
        pubSnap.forEach((docSnap) => existingPubKeys.add(docSnap.id));

        // A. Migrate legacy community/members -> community_followers + community_public (never deleting community/members)
        if (legacySnap.exists()) {
            const legacyList = Array.isArray(legacySnap.data().followers) ? legacySnap.data().followers : [];
            report.legacyCount = legacyList.length;

            for (let i = 0; i < legacyList.length; i++) {
                const u = legacyList[i];
                const cleanPhone = String((u && u.phone) || "").trim();
                const cleanName = String((u && u.name) || "").trim().toUpperCase();
                const cleanGender = u && u.gender === "female" ? "female" : "male";
                if (!cleanName || !/^[0-9]{10}$/.test(cleanPhone)) {
                    report.errors.push(`Invalid legacy record at index ${i}`);
                    continue;
                }
                const key = await hashPhoneToFollowerKey(cleanPhone);

                if (!existingPrivKeys.has(key)) {
                    await setDoc(doc(db, "community_followers", key), {
                        followerKey: key,
                        name: cleanName,
                        phone: cleanPhone,
                        gender: cleanGender,
                        active: true,
                        createdAt: serverTimestamp(),
                        updatedAt: serverTimestamp()
                    });
                    existingPrivKeys.add(key);
                    report.migrated++;
                }

                if (!existingPubKeys.has(key)) {
                    await setDoc(doc(db, "community_public", key), {
                        followerKey: key,
                        name: cleanName,
                        gender: cleanGender,
                        active: true,
                        updatedAt: serverTimestamp()
                    });
                    existingPubKeys.add(key);
                    report.syncedPublic++;
                }
            }
        }

        // B. Sync any existing active community_followers missing from community_public (non-PII fields only)
        for (const item of privActiveList) {
            if (!item.key || !item.name || existingPubKeys.has(item.key)) continue;
            await setDoc(doc(db, "community_public", item.key), {
                followerKey: item.key,
                name: item.name,
                gender: item.gender,
                active: true,
                updatedAt: serverTimestamp()
            });
            existingPubKeys.add(item.key);
            report.syncedPublic++;
        }

        if (report.errors.length > 0) {
            console.warn("Legacy follower migration aborted with record errors:", report.errors);
            return report;
        }
        report.verifiedCount = existingPrivKeys.size;
        report.ok = report.verifiedCount >= report.legacyCount;
        if (report.ok) legacyFollowersMigratedInSession = true;
        return report;
    } catch (err) {
        report.errors.push(err && err.message ? err.message : "Migration failed");
        return report;
    }
};

window.getFollowersFirebase = async function() {
    const mergedByPhone = new Map();
    try {
        const privSnap = await getDocs(collection(db, "community_followers"));
        privSnap.forEach((docSnap) => {
            const d = docSnap.data() || {};
            if (d.active !== false && d.phone) {
                mergedByPhone.set(String(d.phone), {
                    followerKey: docSnap.id,
                    name: d.name || "",
                    phone: d.phone || "",
                    gender: d.gender || "male"
                });
            }
        });
    } catch (e) {}

    try {
        const legacySnap = await getDoc(doc(db, "community", "members"));
        if (legacySnap.exists()) {
            const legacy = Array.isArray(legacySnap.data().followers) ? legacySnap.data().followers : [];
            legacy.forEach((u) => {
                if (u && u.phone && !mergedByPhone.has(String(u.phone))) {
                    mergedByPhone.set(String(u.phone), {
                        followerKey: null,
                        name: u.name || "",
                        phone: u.phone || "",
                        gender: u.gender || "male",
                        legacyOnly: true
                    });
                }
            });
        }
    } catch (e) {}

    return Array.from(mergedByPhone.values());
};

window.renderListFirebase = async function() {
    const listDisplayEl = document.getElementById('listDisplay');
    if (!listDisplayEl) return;
    
    const listDisplay = listDisplayEl.querySelector('tbody');
    if (!listDisplay) return;
    listDisplay.innerHTML = '<tr><td colspan="4">Loading...</td></tr>';
    
    try {
        await window.migrateLegacyFollowersToSeparated();
        const data = await window.getFollowersFirebase();
        if (data.length > 0) {
            listDisplay.innerHTML = '';
            data.forEach((user, index) => {
                const row = document.createElement('tr');
                row.style.borderBottom = "1px solid #ddd";
                const tdName = document.createElement('td');
                tdName.style.padding = "10px";
                tdName.textContent = user.name || "";
                const tdPhone = document.createElement('td');
                tdPhone.style.padding = "10px";
                tdPhone.textContent = user.phone || "";
                const tdGender = document.createElement('td');
                tdGender.style.padding = "10px";
                tdGender.textContent = user.gender || "";
                const tdAct = document.createElement('td');
                tdAct.style.padding = "10px";
                const delBtn = document.createElement('button');
                delBtn.textContent = "Remove";
                delBtn.style.cssText = "color:red; cursor:pointer; background:none; border:none;";
                delBtn.addEventListener("click", () => window.removeFollower(index));
                tdAct.appendChild(delBtn);
                row.append(tdName, tdPhone, tdGender, tdAct);
                listDisplay.appendChild(row);
            });
        } else {
            listDisplay.innerHTML = '<tr><td colspan="4">No followers found.</td></tr>';
        }
    } catch (err) {
        console.warn("Failed to load followers:", err);
        listDisplay.innerHTML = '<tr><td colspan="4" style="color:#dc2626;">Unable to load followers (check permissions or connection).</td></tr>';
    }
};

// 3. ADMIN PANEL: Remove Follower
window.removeFollowerFirebase = async function(index) {
    try {
        const list = await window.getFollowersFirebase();
        if (index < 0 || index >= list.length) return;
        const target = list[index];
        const key = target.followerKey || (target.phone ? await hashPhoneToFollowerKey(target.phone) : null);
        if (key) {
            await deleteDoc(doc(db, "community_followers", key)).catch(() => {});
            await deleteDoc(doc(db, "community_public", key)).catch(() => {});
        }
        const docRef = doc(db, "community", "members");
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            const legacy = Array.isArray(docSnap.data().followers) ? docSnap.data().followers : [];
            const filtered = legacy.filter((u) => String(u && u.phone) !== String(target.phone));
            if (filtered.length !== legacy.length) {
                await updateDoc(docRef, { followers: filtered });
            }
        }
        if (typeof window.renderListFirebase === "function") window.renderListFirebase();
    } catch (err) {
        console.warn("Failed to remove follower:", err);
        alert("Unable to remove follower. Please ensure you are signed in as an authorized administrator.");
    }
};

// 4. ADMIN PANEL: Export Excel
window.exportToExcelFirebase = async function() {
    try {
        const data = await window.getFollowersFirebase();
        let csv = 'Name,Phone,Gender\n';
        data.forEach(u => {
            const safe = (v) => '"' + String(v || "").replace(/"/g, '""') + '"';
            csv += `${safe(u.name)},${safe(u.phone)},${safe(u.gender)}\n`;
        });
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'FollowersList.csv';
        a.click();
    } catch (err) {
        console.warn("Failed to export followers:", err);
        alert("Unable to export followers right now.");
    }
};

// 5. Add Follower & Unfollow (Verified via Trusted Cloudflare Worker Backend)
window.unfollowCommunityUser = async function() {
    try {
        const followerKey = localStorage.getItem("fch_follower_key");
        const followerProof = localStorage.getItem("fch_follower_proof");
        const workerBase = getWorkerBaseUrl();
        if (!followerKey || !followerProof || !workerBase) return false;
        const res = await fetch(`${workerBase}/api/community/unfollow`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ followerKey, followerProof })
        });
        if (!res.ok) return false;
        localStorage.setItem("fch_is_following", "false");
        localStorage.removeItem("fch_fcm_token");
        fetchWorkerPublicMembers();
        window.dispatchEvent(new CustomEvent("fch:follower-changed"));
        return true;
    } catch (err) {
        console.warn("Unfollow failed:", err);
        return false;
    }
};

window.addFollower = async function() {
    const nameInput = document.getElementById('userName');
    const phoneInput = document.getElementById('userPhone');
    if (!nameInput || !phoneInput) return;
    
    const genderToggle = document.getElementById('genderToggle');
    const gender = (genderToggle && genderToggle.checked) ? "female" : "male";

    const name = nameInput.value.trim().toUpperCase();
    const phone = phoneInput.value.trim();

    if (!name || !/^[0-9]{10}$/.test(phone)) {
        alert("कृपया सही नाम और 10 अंकों का नंबर भरें!");
        return;
    }

    const workerBase = getWorkerBaseUrl();
    if (!workerBase) {
        alert("Follower registration backend is not configured yet. Please deploy the Cloudflare Worker and set workerUrl in push-config.js.");
        return;
    }

    try {
        const res = await fetch(`${workerBase}/api/community/follow`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name,
                phone,
                gender,
                followerProof: localStorage.getItem("fch_follower_proof") || ""
            })
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 409 && data.duplicate) {
            alert("⚠️ यह नंबर पहले से रजिस्टर्ड है!");
            return;
        }
        if (!res.ok || !data.ok) {
            throw new Error(data.error || "Registration failed");
        }

        try {
            localStorage.setItem("fch_follower_key", data.followerKey);
            localStorage.setItem("fch_follower_proof", data.followerProof);
            localStorage.setItem("fch_is_following", "true");
        } catch (e) {}
        fetchWorkerPublicMembers();
        window.dispatchEvent(new CustomEvent("fch:follower-changed"));
        
        const popup = document.getElementById('followPopup');
        if (popup) popup.style.display = 'none';
        
        nameInput.value = '';
        phoneInput.value = '';
        if(genderToggle) {
            genderToggle.checked = false;
            if(typeof window.toggleGenderText === "function") window.toggleGenderText();
        }

        window.triggerToast(name);
        if (window.FCHAnalytics) {
            window.FCHAnalytics.track("course_follow", {
                method: "community_form"
            }, "follow_" + Date.now());
        }
        if (window.FCHPush && typeof window.FCHPush.promptNotificationOptInAfterFollow === "function") {
            setTimeout(() => {
                window.FCHPush.promptNotificationOptInAfterFollow({
                    followerPhone: phone,
                    followerName: name
                });
            }, 600);
        }
    } catch (err) {
        console.warn("Failed to add follower:", err);
        alert("Unable to save follower right now. Please check your internet connection or try again later.");
    }
};

// 6. Toast Trigger
window.triggerToast = function(name) {
    const toast = document.getElementById("toast");
    const toastName = document.getElementById("toastName");
    const audio = document.getElementById("toastSound");
    if (toast && toastName) {
        toastName.innerText = "🎉 Welcome to the Family, " + name + "!";
        if(audio) audio.play().catch(e => console.log("Audio play blocked"));
        toast.style.visibility = "visible";
        toast.style.opacity = "1";
        toast.style.transition = "0.5s";
        setTimeout(() => { toast.style.visibility = "hidden"; toast.style.opacity = "0"; }, 7000);
    }
};

// टॉगल बदलने पर टेक्स्ट और उसका रंग (Blue/Pink) अपडेट करने के लिए फंक्शन
window.toggleGenderText = function() {
    const toggle = document.getElementById('genderToggle');
    const genderText = document.getElementById('genderText');
    
    if (toggle && genderText) {
        if (toggle.checked) {
            genderText.innerText = "Female 👩‍💼";
            genderText.className = "gender-text female-mode";
        } else {
            genderText.innerText = "Male 👨‍💼";
            genderText.className = "gender-text male-mode";
        }
    }
}

// कीबोर्ड के Esc बटन से पॉपअप बंद करने के लिए
window.addEventListener('keydown', function(event) {
    if (event.key === 'Escape') {
        const popup = document.getElementById('followPopup');
        if (popup && popup.style.display !== 'none') {
            popup.style.display = 'none'; // पॉपअप बंद कर देगा
            
            // फॉर्म इनपुट्स को भी साफ (Reset) कर देगा
            const nameInp = document.getElementById('userName');
            const phoneInp = document.getElementById('userPhone');
            if (nameInp) nameInp.value = '';
            if (phoneInp) phoneInp.value = '';
            
            const toggle = document.getElementById('genderToggle');
            if(toggle) {
                toggle.checked = false;
                if(typeof window.toggleGenderText === "function") window.toggleGenderText();
            }
        }
    }
});

function syncCommunityPushUI() {
    const btn = document.getElementById("communityPushBtn");
    const statusEl = document.getElementById("communityPushStatus");
    if (!btn || !statusEl) return;

    const status = window.FCHPush && typeof window.FCHPush.getPushStatus === "function"
        ? window.FCHPush.getPushStatus()
        : null;

    if (!status) {
        btn.innerHTML = '<i class="fas fa-bell" aria-hidden="true"></i> <span>Enable Notifications</span>';
        statusEl.textContent = "";
        return;
    }

    btn.className = "community-push-btn is-" + status.state;
    statusEl.className = "community-push-status is-" + status.state;

    if (status.state === "enabled") {
        btn.innerHTML = '<i class="fas fa-check-circle" aria-hidden="true"></i> <span>Notifications Enabled ✓</span>';
        statusEl.textContent = "Notifications Enabled ✓ — You will receive alerts when new courses are published.";
    } else if (status.state === "denied") {
        btn.innerHTML = '<i class="fas fa-ban" aria-hidden="true"></i> <span>Permission Blocked</span>';
        statusEl.textContent = status.detail;
    } else if (status.state === "unsupported") {
        btn.innerHTML = '<i class="fas fa-bell-slash" aria-hidden="true"></i> <span>Notifications Not Supported</span>';
        statusEl.textContent = status.detail;
    } else if (status.state === "not-following") {
        btn.innerHTML = '<i class="fas fa-bell" aria-hidden="true"></i> <span>Enable Notifications</span>';
        statusEl.textContent = "Follow First to Enable Notifications — Click '+ Follow Me' above to join the community.";
    } else {
        btn.innerHTML = '<i class="fas fa-bell" aria-hidden="true"></i> <span>Enable Notifications</span>';
        statusEl.textContent = "You're following! Click 'Enable Notifications' to get new course alerts.";
    }
}

function initCommunityPushUI() {
    const btn = document.getElementById("communityPushBtn");
    const statusEl = document.getElementById("communityPushStatus");
    if (!btn || !statusEl) return;

    syncCommunityPushUI();
    window.addEventListener("fch:push-status-changed", syncCommunityPushUI);
    window.addEventListener("fch:follower-changed", syncCommunityPushUI);

    btn.addEventListener("click", async () => {
        const status = window.FCHPush && typeof window.FCHPush.getPushStatus === "function"
            ? window.FCHPush.getPushStatus()
            : null;
        if (!status) return;

        if (status.state === "not-following") {
            statusEl.className = "community-push-status is-not-following";
            statusEl.textContent = "Follow First to Enable Notifications — Please join the community using '+ Follow Me' first.";
            if (typeof window.openPopup === "function") {
                window.openPopup();
            }
            return;
        }
        if (status.state === "unsupported" || status.state === "denied") {
            statusEl.textContent = status.detail;
            return;
        }
        if (status.state === "enabled") {
            statusEl.className = "community-push-status is-enabled";
            statusEl.textContent = "Notifications Enabled ✓ — Already active on this device.";
            return;
        }

        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> <span>Enabling...</span>';
        try {
            const res = await window.FCHPush.enablePushNotifications();
            if (res.ok) {
                syncCommunityPushUI();
                statusEl.className = "community-push-status is-enabled";
                statusEl.textContent = "Success! Notifications Enabled ✓ — You will now receive follower course updates.";
            } else {
                syncCommunityPushUI();
                statusEl.textContent = res.message || "Unable to enable notifications.";
            }
        } catch (err) {
            syncCommunityPushUI();
            statusEl.textContent = (err && err.message) ? err.message : "Unable to enable notifications.";
        } finally {
            btn.disabled = false;
        }
    });
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCommunityPushUI);
} else {
    initCommunityPushUI();
}
