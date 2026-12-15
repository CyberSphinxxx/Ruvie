import { getPlatform } from "../../../platform";
import { publicCache } from "../../../lib/resources";

// Readers also reuse the provider metadata. Keep this bounded and discard
// it with the public scope, including requests finishing after a reset.
const providers = publicCache(32);
export function sourceCache() {
  return providers(getPlatform());
}
