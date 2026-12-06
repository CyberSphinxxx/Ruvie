import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime, normalizePlatformError } from "../../platform";

export async function getText(
  url: string,
  headers: Record<string, string> = {},
): Promise<string> {
  if (isTauriRuntime()) {
    try {
      return await invoke<string>("content_fetch_text", {
        url,
        referer: headers.Referer ?? "",
        ajax: headers["X-Requested-With"] === "XMLHttpRequest",
      });
    } catch (error) {
      throw normalizePlatformError(error);
    }
  }
  throw new Error(
    "Online anime and reading sources use Ruvie's built-in desktop proxy. Open this title in the desktop app.",
  );
}
export async function getJson<T>(
  url: string,
  headers: Record<string, string> = {},
): Promise<T> {
  return JSON.parse(await getText(url, headers)) as T;
}
export async function createLocalMediaProxyUrl(
  url: string,
  referer = "",
): Promise<string> {
  if (!/^https:\/\//i.test(url))
    throw new Error("The source returned an invalid media address.");
  if (!isTauriRuntime())
    throw new Error("Online media uses the desktop app’s built-in proxy.");
  return invoke<string>("content_proxy_url", { url, referer });
}
