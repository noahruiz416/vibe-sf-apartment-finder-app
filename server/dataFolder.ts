/** Where the listings, notes and agents are stored. An update must never lose this folder. */
import { existsSync } from "node:fs";
import { cp } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

/** `root` is the folder of the app, and `setting` is VIBE_DATA_DIR. */
export function dataFolder(root: string, setting: string | undefined, home = homedir()): string {
  if (setting) return resolve(root, setting.replace(/^~(?=[\\/]|$)/, () => home));
  const inside = join(root, "data");
  // The installer replaces the whole app folder, so a copy that it made keeps its data beside it.
  const installed = resolve(root) === resolve(home, ".vibe-apartments", "app");
  return installed && !existsSync(inside) ? resolve(root, "..", "data") : inside;
}

/** For the installer: copies data that is inside the old app folder to the same place in the new one. Returns whether there was any. */
export async function keepData(old: string, next: string, setting: string | undefined, home = homedir()): Promise<boolean> {
  const folder = dataFolder(old, setting, home);
  const inside = relative(old, folder);
  if (isAbsolute(inside) || /^\.\.([\\/]|$)/.test(inside) || !existsSync(folder)) return false;
  if (!inside) throw new Error("VIBE_DATA_DIR is the folder of the app, which an update replaces. Move your data to another folder, set VIBE_DATA_DIR to it and update again");
  if (existsSync(join(next, inside))) throw new Error(`VIBE_DATA_DIR is ${inside}, a folder that belongs to the app. Move your data to another folder, set VIBE_DATA_DIR to it and update again`);
  await cp(folder, join(next, inside), { recursive: true, preserveTimestamps: true });
  return true;
}
