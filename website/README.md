# Ruvie on Cloudflare Pages

Serve only [public/](public/). The folder contains the complete static site. There is no build step, package install, Tauri bridge, API key, or connection to a visitor’s desktop library. The app’s own `public/` and `dist/` directories are separate.

## Page design

- The opening uses Ruvie’s tagline, Rui, and a twilight train illustration inspired by the repository banner. The main action leads to the download chooser. It highlights a likely OS, leaving the visitor in control of which package to install.
- The preview offers four actual desktop views with sample content. Each screenshot opens at full size. The gallery stays still until the visitor selects a view.
- The illustrated story “The last train home” demonstrates text sizes from 16 to 32 px, the novel reader’s five line heights, and the six app palettes. Its controls affect only the example on this page.
- The installer list explains platform differences and links directly to the project’s GitHub release assets. The FAQ explains file formats, online availability, privacy, and updates.

## Preview and test

Open `website/public/index.html` directly for an offline preview. To exercise release checks, serve the folder from the repository root and visit [localhost](http://127.0.0.1:4388/).

```sh
python -m http.server 4388 --bind 127.0.0.1 --directory website/public
```

With the repository’s existing development dependencies installed, run `node --test website/check.mjs` to check local links, installer selection, incomplete releases, gallery controls, and reader settings. These checks use jsdom and stay outside the published folder. The simple preview server does not apply Cloudflare’s `_headers` rules.

## Publish

The Cloudflare Pages project for [ruvie.pages.dev](https://ruvie.pages.dev) uses Git integration. The [static site settings](https://developers.cloudflare.com/pages/framework-guides/deploy-anything/) are relative to the site root. The [build watch path](https://developers.cloudflare.com/pages/configuration/build-watch-paths/) is relative to the repository root.

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Framework preset | None |
| Root directory | `website` |
| Build command | `exit 0` |
| Build output directory | `public` |
| Included repository paths | `website/public/*` |

After deploying, verify the root URL, the full-size screenshot links, a reader theme, and each installer link against the [published release](https://github.com/CyberSphinxxx/Ruvie/releases/latest). Keep deployment independent of desktop builds and release tags.

## Maintenance

The only runtime request beyond the site is an anonymous GitHub API check for the latest stable release. The bundled HTML links remain usable without JavaScript or when GitHub is unavailable. The page switches all links together only when a newer version has the expected five uploaded installers. If installer naming changes, update the HTML links, the filename rules in `public/site.js`, and `check.mjs` together. Refresh the fallback links and version labels periodically using a verified published release.

The site keeps its own copies of Rui and the Inter variable font with its OFL license. The screenshots and background are local WebP files. Refresh the screenshots with non-personal sample content when the interface changes. If the app palettes or reading preferences change, update the example independently.
