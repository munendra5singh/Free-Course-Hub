export function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^(https?:\/\/|\/|\.\/|\.\.\/|#|sections\/|roadmap\/)/i.test(s)) {
    return s;
  }
  return "";
}

export function sanitizeAccentColor(raw) {
  const s = String(raw || "").trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  return "#4f46e5";
}

export function typeIconClass(type) {
  const t = String(type || "").toLowerCase();
  if (t.includes("festival")) return "fas fa-sparkles";
  if (t.includes("important") || t.includes("notice")) return "fas fa-exclamation-circle";
  if (t.includes("course")) return "fas fa-graduation-cap";
  if (t.includes("feature")) return "fas fa-bolt";
  if (t.includes("welcome")) return "fas fa-hand-sparkles";
  return "fas fa-bullhorn";
}

/**
 * Shared announcement markup builder used by BOTH the live public website
 * (js_files/announcements.js) and the Admin Panel Live Preview
 * (js_files/admin-announcements.js) so both render identically.
 */
export function buildAnnouncementMarkup(ann) {
  const style = ann && ann.displayStyle ? ann.displayStyle : "bar";
  const accent = sanitizeAccentColor(ann && ann.backgroundColor);
  const href = sanitizeUrl(ann && ann.buttonUrl);
  const hasButton = Boolean(ann && ann.buttonText && href);
  const imgUrl = sanitizeUrl(ann && ann.imageUrl);
  const title = (ann && ann.title) || "Announcement Title";
  const desc = (ann && ann.description) || "";
  const typeLabel = (ann && ann.type) || "Website Update";
  const idAttr = ann && ann.id ? ` data-ann-id="${escapeHtml(ann.id)}"` : "";

  if (style === "bar") {
    const btn = hasButton
      ? `<a class="fch-ann-cta-sm" href="${escapeHtml(href)}">${escapeHtml(ann.buttonText)}</a>`
      : "";
    return `
      <div class="fch-ann-bar"${idAttr} style="--ann-accent:${escapeHtml(accent)};">
        <div class="fch-ann-bar-main">
          <span class="fch-ann-bar-icon" aria-hidden="true"><i class="${typeIconClass(typeLabel)}"></i></span>
          <span class="fch-ann-badge">${escapeHtml(typeLabel)}</span>
          <span class="fch-ann-bar-title" title="${escapeHtml(title)}">${escapeHtml(title)}</span>
        </div>
        <div class="fch-ann-bar-actions">
          ${btn}
          <button type="button" class="fch-ann-close-btn" aria-label="Dismiss announcement">&times;</button>
        </div>
      </div>
    `;
  }

  if (style === "banner") {
    const btn = hasButton
      ? `<a class="fch-ann-cta-btn" href="${escapeHtml(href)}">${escapeHtml(ann.buttonText)} <i class="fas fa-arrow-right" style="font-size:11px;"></i></a>`
      : "";
    return `
      <div class="fch-ann-banner"${idAttr} style="--ann-accent:${escapeHtml(accent)};">
        <div class="fch-ann-banner-body">
          <span class="fch-ann-badge"><i class="${typeIconClass(typeLabel)}"></i> ${escapeHtml(typeLabel)}</span>
          <h3>${escapeHtml(title)}</h3>
          ${desc ? `<p>${escapeHtml(desc)}</p>` : ""}
          ${btn}
        </div>
        ${imgUrl ? `<div class="fch-ann-banner-media"><img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(title)}" loading="lazy" /></div>` : ""}
        <button type="button" class="fch-ann-close-btn" aria-label="Dismiss banner">&times;</button>
      </div>
    `;
  }

  // Default: "popup"
  const popupBtn = hasButton
    ? `<div class="fch-ann-popup-footer"><a class="fch-ann-cta-btn" href="${escapeHtml(href)}">${escapeHtml(ann.buttonText)} <i class="fas fa-arrow-right" style="font-size:11px;"></i></a></div>`
    : "";
  return `
    <div class="fch-ann-popup-card" style="--ann-accent:${escapeHtml(accent)};">
      ${imgUrl ? "" : `<div class="fch-ann-popup-accent-top"></div>`}
      <button type="button" class="fch-ann-popup-close" aria-label="Close popup">&times;</button>
      ${imgUrl ? `<div class="fch-ann-popup-media"><img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(title)}" /></div>` : ""}
      <div class="fch-ann-popup-body">
        <span class="fch-ann-badge"><i class="${typeIconClass(typeLabel)}"></i> ${escapeHtml(typeLabel)}</span>
        <h3>${escapeHtml(title)}</h3>
        ${desc ? `<p>${escapeHtml(desc)}</p>` : ""}
        ${popupBtn}
      </div>
    </div>
  `;
}
