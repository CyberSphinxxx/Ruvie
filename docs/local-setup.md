# Local installation

Workspace: `C:\L3mxr\Github Repositories\Ruvie`.

The repository was cloned from `https://github.com/CyberSphinxxx/Ruvie` on 2026-12-04. Node 24.19.0 and npm 11.17.0 were already available. Installed dependencies with `npm ci`, using the existing lockfile; the audit reported zero vulnerabilities. Approved only the locked SWC, esbuild and ffmpeg install scripts required by this repository.

Rust 1.100.1 with Cargo, rustfmt and Clippy was installed under the ignored `.toolchains/cargo` and `.toolchains/rustup` directories. No global PATH change is needed: existing npm scripts use `scripts/run-with-rust.mjs`. Rust dependencies were fetched with `cargo fetch --locked`.

The launcher now invokes the locally installed Tauri CLI directly instead of requiring `npx.cmd` in child processes. Vite and Vitest ignore the workspace Rust `target` directory; watching native build executables previously crashed the preview with `EBUSY` on Windows.

The existing Visual Studio Build Tools 2026 installation lacked C++ tools. The required C++ workload and Windows SDK were installed through Microsoft's existing installer. WebView2 Runtime 158.0.4370.45 was already present.

## Run

```powershell
npm run dev           # Native desktop app
npm run dev:web       # Browser preview on http://127.0.0.1:5173
npm run tauri:build   # Native release executable and installer
```

For online playback, open **Stream**, enter a TMDB/IMDb ID and click **Load player**. For catalog-linked history, configure a TMDB key in desktop Settings, choose the TMDB catalog under Movies/Series, open a title and select **Stream on VidSrc**. The key stays in the OS vault. Streaming needs internet; the direct-ID page does not require a key and does not save history.

On this managed machine SWC's native binary cache cannot initialize inside the restricted filesystem sandbox. The frontend commands were verified with approved execution outside that sandbox; this is a tooling/cache permission issue, not an application runtime requirement. A normal user terminal can use the commands above.

## Checks

- `npm ci`: passed; zero reported audit vulnerabilities.
- `npm test -- --maxWorkers=1 --testTimeout=30000 --hookTimeout=30000`: 38 tests passed across 13 files. Earlier attempts under concurrent first-build load hit worker startup / default timeout limits; the final bounded run passed.
- `npm run lint`: passed with no warnings.
- `npm run build`: passed, including TypeScript checking. Vite retains its existing large-chunk advisory for the main/HLS bundles.
- `npm run test:rust`: 42 tests passed (39 core, 3 Tauri), including the new streaming persistence/migration tests and top-level navigation guard.
- `npm run fmt:check`: passed.
- `git diff --check`: passed.
- Native Tauri dev build: passed and launched `target/debug/ruvie.exe` with an isolated `.toolchains/native-smoke-data` directory. The native Ruvie window was discovered; the computer-use helper timed out when attempting to inspect it, so native UI playback was not verified.
- Live in-app browser: verified provider player loading, keyboard playback activation, a validated **Playing** event, close/reload/alternate controls, TV fields, and reflow without horizontal overflow at the 320px viewport override. Provider-side anti-devtool console errors were observed, not suppressed.

Native tests cover SQLite persistence; the initial live browser playback session was direct-ID mode and did not save library history. HiAnime, MangaKatana and NovelBin scrapers were researched but not installed. No release installer was packaged or published.

## UI overhaul follow-up

The later UI overhaul uses the user-supplied TMDB read token, saved in the OS vault. A real metadata-only development snapshot enables browser review without exposing that credential. Frontend coverage now totals 46 tests across 16 files. See [research, theme extension and verification](ui-overhaul-research.md) for the current interface and preview boundaries. Run `npm run dev:web` for the review preview or `npm run dev` for native features and persistent storage.
