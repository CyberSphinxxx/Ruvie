import { useState } from "react";
import { ArrowUpRight, CodeXml, MessageSquare, UserRound } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getPlatform } from "../../platform";
import { APP_VERSION, RELEASE_REPO } from "../updates/releases";
import { settingsControls } from "./settingsControls";

const owner = RELEASE_REPO.split("/")[0];
const repository = `https://github.com/${RELEASE_REPO}`;
const links = [
  { id: "profile", icon: UserRound, url: `https://github.com/${owner}`, detail: `@${owner}` },
  { id: "project", icon: CodeXml, url: repository, detail: RELEASE_REPO },
  { id: "issues", icon: MessageSquare, url: `${repository}/issues`, detail: "Bugs and feature requests" },
] as const;

export function AboutRuvie() {
  const [failedLink, setFailedLink] = useState("");
  return (
    <section className="settings-section" aria-labelledby="ruvie-about">
      <div className="about-intro">
        <div>
          <h2 id="ruvie-about">Ruvie <small>v{APP_VERSION}</small></h2>
          <p>One library for your movies, shows, anime, manga and novels.</p>
        </div>
        <img src="/mascot/rui-movie-night.png" alt="" />
      </div>

      <div className="settings-group">
        <div className="about-developer">
          <span aria-hidden="true">JG</span>
          <div>
            <h3>John Lemar L. Gonzales</h3>
            <p>I’m the developer behind Ruvie. Found a bug or have an idea? Let me know on GitHub.</p>
          </div>
        </div>
        {links.map(({ id, icon: Icon, url, detail }) => (
          <a key={id} className="about-link" data-setting={id} href={url} target="_blank" rel="noopener noreferrer"
            onClick={event => {
              if (getPlatform().runtime !== "tauri") return;
              event.preventDefault();
              setFailedLink("");
              void openUrl(url).catch(() => setFailedLink(url));
            }}>
            <Icon size={17} aria-hidden="true" />
            {settingsControls[id].label}
            <span>{detail}</span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        ))}
        {failedLink && <p role="alert">Couldn’t open the browser. Copy this address to visit the page <code>{failedLink}</code></p>}
      </div>

      <div className="settings-group catalog-credits">
        <h3>Catalog information and artwork</h3>
        <p><img src="/branding/tmdb.svg" alt="TMDB" width="80" height="11" />
          This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
        <p><strong>FlickLedger</strong> Movie and TV discovery, title details and artwork via flickledger.com.</p>
        <p><strong>Wikidata</strong> Film series names and membership from www.wikidata.org (CC0).</p>
        <p><strong>TVmaze</strong> Episode lists and stills from www.tvmaze.com. Ruvie selects numbered episodes and formats the lists for the player. Episode data is available under CC BY-SA 4.0 (creativecommons.org/licenses/by-sa/4.0/).</p>
        <p><strong>AniList</strong> Anime and manga information comes from AniList’s public catalog.</p>
      </div>
    </section>
  );
}
