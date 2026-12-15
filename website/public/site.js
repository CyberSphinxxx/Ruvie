const header = document.querySelector(".masthead");
function updateHeader() {
  header.classList.toggle("scrolled", window.scrollY > 32);
}
updateHeader();
window.addEventListener("scroll", updateHeader, { passive: true });

function showInstallationHelp() {
  document.querySelector("#install").open = true;
}
if (location.hash === "#install") showInstallationHelp();
document.querySelector('a[href="#install"]').addEventListener("click", showInstallationHelp);

const previews = {
  movies: {
    alt: "Ruvie’s Movies view with Dune Part Two in the spotlight and a shelf of movie posters.",
    caption: "Browse movies by genre or mood, then save a pick for movie night.",
  },
  anime: {
    alt: "The Anime section showing Pokémon and a row of anime covers.",
    caption: "Explore anime by mood, from cozy and light to dark and tense.",
  },
  home: {
    alt: "Home with a movie ready to resume and an anime, a manga, and a novel on the Continue shelf.",
    caption: "Go back to a scene, a page, or a paragraph from the same shelf.",
  },
  search: {
    alt: "The search window with Manga selected alongside movies, series, anime, light novels, and the local library.",
    caption: "Look for your next read in the manga catalog or search your own collection.",
  },
};

function enableChoices(group, onChoose) {
  const choices = group.querySelectorAll("button");
  for (const choice of choices) {
    choice.addEventListener("click", () => {
      for (const button of choices) {
        button.setAttribute("aria-pressed", String(button === choice));
      }
      onChoose(choice.dataset);
    });
  }
}

const views = document.querySelector(".views");
enableChoices(views, ({ view }) => {
  const screenshot = document.querySelector("#screenshot");
  screenshot.src = "assets/" + view + ".webp";
  screenshot.alt = previews[view].alt;
  document.querySelector(".window").href = screenshot.src;
  document.querySelector("#caption").textContent = previews[view].caption;
});
views.hidden = false;

const sample = document.querySelector(".sample");
const prose = sample.querySelector(".prose");
const controls = document.querySelector(".controls");
const smaller = controls.querySelector("#smaller");
const larger = controls.querySelector("#larger");
const height = controls.querySelector("#height");
let size = 20;

function resizeText(change) {
  size = Math.max(16, Math.min(size + change, 32));
  prose.style.fontSize = size + "px";
  controls.querySelector("#size").value = size + "px";
  smaller.disabled = size === 16;
  larger.disabled = size === 32;
}

smaller.addEventListener("click", () => resizeText(-2));
larger.addEventListener("click", () => resizeText(2));
height.addEventListener("change", () => { prose.style.lineHeight = height.value; });
enableChoices(controls.querySelector(".themes"), ({ theme }) => { sample.dataset.theme = theme; });
controls.hidden = false;

// Suggest a platform, but leave the architecture and package choice to the visitor.
const ua = navigator.userAgent;
if (!/Android|Mobile|CrOS/i.test(ua) && !(/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
  const platform = /Windows/i.test(ua) ? "windows"
    : /Macintosh/i.test(ua) ? "macos"
    : /Linux/i.test(ua) ? "linux" : null;
  if (platform) {
    const row = document.getElementById(platform);
    row.classList.add("detected");
    row.querySelector("h3").setAttribute("aria-description", "Detected operating system");
    document.querySelector("#get-app").textContent = "Download for " + row.querySelector("h3").textContent;
  }
}

// Keep the known-good HTML links when GitHub is offline, rate limited or
// missing any installer. Never follow arbitrary URLs returned by the API.
async function checkRelease() {
  const response = await fetch("https://api.github.com/repos/CyberSphinxxx/Ruvie/releases/latest", {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return;
  const { tag_name: tag, assets, draft, prerelease } = await response.json();
  if (draft || prerelease || !/^v\d+\.\d+\.\d+$/.test(tag) || !Array.isArray(assets)) return;
  const current = document.querySelector("[data-version]").textContent;
  if (tag.localeCompare(current, "en", { numeric: true }) <= 0) return;

  const links = [...document.querySelectorAll("[data-file]")];
  const filenames = links.map(link => "Ruvie_" + tag.slice(1) + "_" + link.dataset.file);
  const ready = filenames.every(name => assets.some(asset =>
    asset.name === name && asset.state === "uploaded" && asset.size > 0
  ));
  if (!ready) return;

  const base = "https://github.com/CyberSphinxxx/Ruvie/releases/";
  links.forEach((link, index) => { link.href = base + "download/" + tag + "/" + filenames[index]; });
  document.querySelectorAll("[data-version]").forEach(node => { node.textContent = tag; });
  document.querySelectorAll("[data-notes]").forEach(link => { link.href = base + "tag/" + tag; });
}

if (location.protocol !== "file:") checkRelease().catch(() => { /* Use the bundled release. */ });
