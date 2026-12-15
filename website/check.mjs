// Optional repository checks only. Cloudflare serves public/ directly.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const root = new URL("./public/", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const script = readFileSync(new URL("site.js", root), "utf8");
const repository = "https://github.com/CyberSphinxxx/Ruvie/releases/";
const files = ["x64-setup.exe", "aarch64.dmg", "x64.dmg", "amd64.deb", "amd64.AppImage"];

async function render(release, userAgent, touchPoints = 0) {
  const { window } = new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only" });
  if (userAgent) Object.defineProperty(window.navigator, "userAgent", { value: userAgent });
  Object.defineProperty(window.navigator, "maxTouchPoints", { value: touchPoints });
  window.fetch = async () => ({ ok: true, json: async () => release });
  window.eval(script);
  await new Promise(resolve => setImmediate(resolve));
  return window.document;
}

function assertDownloads(page, tag) {
  const targets = [...page.querySelectorAll("[data-file]")].map(link => link.href);
  assert.deepEqual(targets, files.map(file => repository + "download/" + tag + "/Ruvie_" + tag.slice(1) + "_" + file));
  const notes = page.querySelector("#download [data-notes]");
  assert.deepEqual([...page.querySelectorAll("[data-notes]")], [notes]);
  assert.equal(notes.href, repository + "tag/" + tag);
  assert.equal(notes.querySelector("[data-version]").textContent, tag);
}

test("standalone page has working assets, anchors and five installers without JS", () => {
  const page = new JSDOM(html).window.document;
  const ids = [...page.querySelectorAll("[id]")].map(element => element.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const node of page.querySelectorAll("[src], [href]")) {
    const path = node.getAttribute("src") ?? node.getAttribute("href");
    if (path.startsWith("#")) assert.ok(page.getElementById(path.slice(1)), path);
    else if (!path.startsWith("https://")) assert.ok(existsSync(new URL(path, root)), path);
  }
  assertDownloads(page, page.querySelector("[data-version]").textContent);
});

test("the story has one illustration and downloads lead directly to installation help", async () => {
  const page = await render(null);
  assert.deepEqual([...page.querySelectorAll("#reader img, #download img")], [page.querySelector(".chapter-art img")]);
  const help = page.querySelector("#install");
  assert.equal(help.open, false);
  page.querySelector('#download a[href="#install"]').click();
  assert.equal(help.open, true);
});

test("only a complete, stable release replaces all download links and notes", async () => {
  const fallback = new JSDOM(html).window.document.querySelector("[data-version]").textContent;
  const tag = "v99.10.0";
  const assets = files.map(file => ({ name: "Ruvie_99.10.0_" + file, size: 100, state: "uploaded" }));
  const release = { tag_name: tag, assets };
  assertDownloads(await render(release), tag);
  for (const invalid of [
    null, { ...release, prerelease: true }, { ...release, draft: true },
    { ...release, assets: assets.slice(1) }, { ...release, tag_name: "v99.10.0/other" },
    { ...release, assets: [{ ...assets[0], size: 0 }, ...assets.slice(1)] },
  ]) {
    assertDownloads(await render(invalid), fallback);
  }
});

test("platform hints leave all downloads accessible, including on mobile", async () => {
  for (const [agent, platform, touchPoints] of [
    ["Windows NT 10.0; Win64", "Windows"],
    ["Macintosh; Intel Mac OS X", "macOS"],
    ["Macintosh; Intel Mac OS X", null, 5],
    ["X11; Linux x86_64", "Linux"],
    ["Linux; Android 14; Mobile", null],
    ["iPhone; CPU iPhone OS", null],
    ["X11; CrOS x86_64", null],
  ]) {
    const page = await render(null, agent, touchPoints);
    assert.equal(page.querySelector("#get-app").textContent, platform ? "Download for " + platform : "Download Ruvie");
    assert.equal(page.querySelector(".detected h3")?.textContent ?? null, platform);
    assert.equal(page.querySelectorAll("[data-file]").length, files.length);
  }
});

test("gallery and reader controls stay in sync with their previews", async () => {
  const page = await render(null);
  for (const button of page.querySelectorAll("[data-view]")) {
    button.click();
    const src = page.querySelector("#screenshot").getAttribute("src");
    assert.equal(src, "assets/" + button.dataset.view + ".webp");
    assert.ok(existsSync(new URL(src, root)));
    assert.equal(page.querySelector(".window").href, page.querySelector("#screenshot").src);
    assert.deepEqual([...page.querySelectorAll('.views [aria-pressed="true"]')], [button]);
  }
  for (const button of page.querySelectorAll("button[data-theme]")) {
    button.click();
    assert.equal(page.querySelector(".sample").dataset.theme, button.dataset.theme);
    assert.deepEqual([...page.querySelectorAll('.themes [aria-pressed="true"]')], [button]);
  }
  const height = page.querySelector("#height");
  for (const option of height.options) {
    height.value = option.value;
    height.dispatchEvent(new page.defaultView.Event("change"));
    assert.equal(page.querySelector(".prose").style.lineHeight, option.value);
  }
  for (const [selector, limit] of [["#larger", "32px"], ["#smaller", "16px"]]) {
    const button = page.querySelector(selector);
    for (let i = 0; i < 10; i++) button.click();
    assert.equal(button.disabled, true);
    assert.equal(page.querySelector("#size").value, limit);
    assert.equal(page.querySelector(".prose").style.fontSize, limit);
  }
});
