/* arm64 core rootfs — download list.
   Loads the latest GitHub Release live via the GitHub API (assets carry
   size, download URL and sha256 digest).
   Falls back to the bundled data.json snapshot if the API is unreachable. */
"use strict";

const REPO = "nopvi/rootfs";
const API_LATEST = "https://api.github.com/repos/" + REPO + "/releases/latest";

const NAMES = {
  "debian": "Debian", "debian-sid": "Debian Sid", "ubuntu": "Ubuntu",
  "ubuntu-lts": "Ubuntu LTS", "kali": "Kali Linux", "parrot": "Parrot",
  "blackarch": "BlackArch", "arch": "Arch Linux ARM", "manjaro": "Manjaro",
  "void": "Void Linux", "gentoo": "Gentoo", "fedora": "Fedora",
  "almalinux": "AlmaLinux", "rockylinux": "Rocky Linux", "centos": "CentOS Stream",
  "opensuse": "openSUSE Tumbleweed", "opensuse-leap": "openSUSE Leap",
  "oraclelinux": "Oracle Linux", "amazonlinux": "Amazon Linux",
  "alpine": "Alpine", "busybox": "BusyBox",
};
const HUES = {
  debian: 350, "debian-sid": 345, ubuntu: 28, "ubuntu-lts": 24, kali: 222,
  parrot: 190, blackarch: 265, arch: 205, manjaro: 140, void: 95, gentoo: 275,
  fedora: 210, almalinux: 330, rockylinux: 160, centos: 45, opensuse: 105,
  "opensuse-leap": 120, oraclelinux: 18, amazonlinux: 38, alpine: 195, busybox: 55,
};
const ORDER = Object.keys(NAMES);

const $ = (s) => document.querySelector(s);
const grid = $("#grid"), searchEl = $("#search"), sortEl = $("#sort");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = matchMedia("(pointer: fine)").matches;

let all = [];       // normalized distros
let releaseTag = "";
let initDone = false;

function fmtSize(bytes) {
  if (!bytes && bytes !== 0) return "—";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / 1048576).toFixed(1) + " MB";
  return (bytes / 1073741824).toFixed(2) + " GB";
}
function fmtDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toISOString().slice(0, 10);
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---- load data: live release first, snapshot fallback ---- */
function normalize(manifestLike, isSnapshot) {
  const distros = (manifestLike.distros || []).map((d) => ({
    distro: d.distro,
    filename: d.filename,
    size_bytes: d.size_bytes != null ? d.size_bytes : (d.size_mb ? Math.round(d.size_mb * 1048576) : 0),
    sha256: d.sha256 || "",
    download_url: d.download_url || "",
    isSnapshot: !!isSnapshot,
  })).filter((d) => d.filename && d.download_url);
  distros.sort((a, b) => {
    const ia = ORDER.indexOf(a.distro), ib = ORDER.indexOf(b.distro);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.distro.localeCompare(b.distro);
  });
  return {
    tag: manifestLike.release_tag || manifestLike.tag_name || "",
    when: manifestLike.generated_at || manifestLike.published_at || "",
    distros,
  };
}

async function loadLive() {
  const res = await fetch(API_LATEST, { headers: { Accept: "application/vnd.github+json" } });
  if (!res.ok) throw new Error("release api " + res.status);
  const rel = await res.json();
  const tag = rel.tag_name;
  // One API request gives everything: each asset has name, size, download URL
  // and a "digest" field ("sha256:<hash>"). (The release manifest.json itself
  // is served without CORS headers, so browsers cannot fetch it cross-origin.)
  const distros = (rel.assets || [])
    .filter((a) => a.name.endsWith("-arm64-core.tar.gz"))
    .map((a) => ({
      distro: a.name.replace(/-arm64-core\.tar\.gz$/, ""),
      filename: a.name,
      size_bytes: a.size,
      sha256: (a.digest || "").replace(/^sha256:/, ""),
      download_url: a.browser_download_url,
    }));
  if (!distros.length) throw new Error("no tarball assets in release");
  return normalize({ release_tag: tag, published_at: rel.published_at, distros }, false);
}

async function loadSnapshot() {
  const res = await fetch("data.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("snapshot " + res.status);
  return normalize(await res.json(), true);
}

async function load() {
  try {
    return await loadLive();
  } catch (e) {
    console.warn("live release load failed, using snapshot:", e);
    try {
      const snap = await loadSnapshot();
      $("#source-note").textContent =
        "Showing saved snapshot " + snap.tag + " (live release list unreachable right now).";
      return snap;
    } catch (e2) {
      console.warn(e2);
      $("#grid").innerHTML = "";
      $("#error").hidden = false;
      $("#stat-tag").textContent = "unavailable";
      return null;
    }
  }
}

/* ---- render ---- */
function cardHTML(d) {
  const name = NAMES[d.distro] || d.distro;
  const hue = HUES[d.distro] != null ? HUES[d.distro] : 230;
  const initial = esc(name.charAt(0));
  const shaShort = d.sha256 ? d.sha256.slice(0, 12) + "…" : "—";
  const shaUrl = d.download_url + ".sha256";
  const curl = "curl -LO " + d.download_url;
  return `
  <article class="card" data-distro="${esc(d.distro)}" data-name="${esc((name + " " + d.distro).toLowerCase())}">
    <div class="card-inner">
      <div class="card-top">
        <div class="avatar" style="--h:${hue}" aria-hidden="true">${initial}</div>
        <span class="badge">ARM64</span>
      </div>
      <h3>${esc(name)}</h3>
      <div class="file">${esc(d.filename)}</div>
      <div class="meta"><span>${fmtSize(d.size_bytes)}</span><span>linux/arm64</span><span>tar.gz</span></div>
      <div class="sha" title="${esc(d.sha256)}">
        <span>sha256</span><code>${esc(shaShort)}</code>
        ${d.sha256 ? `<button class="mini-btn" type="button" data-copy-text="${esc(d.sha256)}" aria-label="Copy sha256 for ${esc(name)}">Copy</button>` : ""}
      </div>
      <div class="card-actions">
        <a class="btn primary" href="${esc(d.download_url)}" download>↓ Download</a>
        <button class="icon-btn" type="button" data-copy-text="${esc(curl)}"
          title="Copy curl command" aria-label="Copy curl command for ${esc(name)}">${
          "</>"}</button>
      </div>
      <a class="sha-link" href="${esc(shaUrl)}" download>.sha256 file ↓</a>
    </div>
  </article>`;
}

function render() {
  const q = searchEl.value.trim().toLowerCase();
  let list = all.filter((d) =>
    !q || d.distro.includes(q) || (NAMES[d.distro] || "").toLowerCase().includes(q) ||
    d.filename.includes(q));

  const mode = sortEl.value;
  if (mode === "small") list = [...list].sort((a, b) => a.size_bytes - b.size_bytes);
  else if (mode === "large") list = [...list].sort((a, b) => b.size_bytes - a.size_bytes);
  // "name" keeps the curated release order already applied at load time

  grid.innerHTML = list.map(cardHTML).join("");
  $("#empty").hidden = list.length !== 0;
  $("#count").textContent = list.length === all.length
    ? all.length + " distros"
    : list.length + " of " + all.length + " distros";

  if (!reduceMotion && finePointer) attachTilt();
  if (!initDone) { initDone = true; }
}

/* 3D tilt following the pointer, with a moving highlight (--mx/--my) */
function attachTilt() {
  grid.querySelectorAll(".card").forEach((card) => {
    card.addEventListener("pointermove", (e) => {
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      card.style.transform =
        "rotateX(" + ((0.5 - py) * 12).toFixed(2) + "deg) rotateY(" + ((px - 0.5) * 14).toFixed(2) + "deg) scale(1.03)";
      card.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
      card.style.setProperty("--my", (py * 100).toFixed(1) + "%");
    });
    card.addEventListener("pointerleave", () => { card.style.transform = ""; });
  });
}

/* ---- copy helpers + toast ---- */
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}
async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg || "Copied ✓");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast(msg || "Copied ✓");
  }
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-copy-text]");
  if (btn) { copyText(btn.dataset.copyText); return; }
  const block = e.target.closest("[data-copy]");
  if (block) {
    const el = document.getElementById(block.dataset.copy);
    if (el) copyText(el.innerText.trim(), "Copied ✓");
  }
});

/* ---- boot ---- */
searchEl.addEventListener("input", render);
sortEl.addEventListener("change", render);

load().then((data) => {
  if (!data || !data.distros.length) return;
  all = data.distros;
  releaseTag = data.tag;

  $("#stat-count").textContent = all.length;
  $("#stat-size").textContent = fmtSize(all.reduce((s, d) => s + d.size_bytes, 0));
  $("#stat-tag").textContent = data.tag || "latest";
  $("#stat-date").textContent = fmtDate(data.when);
  if (data.tag) {
    $("#source-note").textContent = data.distros[0].isSnapshot
      ? $("#source-note").textContent
      : "Live from release " + data.tag + " · sizes and sha256 taken from the release assets.";
    const relUrl = "https://github.com/" + REPO + "/releases/tag/" + encodeURIComponent(data.tag);
    $("#latest-link").href = relUrl;
    $("#latest-link").textContent = data.tag;
  }
  render();
});
