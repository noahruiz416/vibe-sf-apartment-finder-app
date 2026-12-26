/** JSON files in the data folder, readable only by you because one holds agents' API keys. */
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Storage } from "../src/engine/storage";

export function fileStorage(folder: string): Storage {
  const loaded = new Map<string, { modified: number; value: unknown }>();
  const path = (name: string) => join(folder, `${name}.json`);
  return {
    async read<T>(name: string) {
      const modified = (await stat(path(name)).catch(() => null))?.mtimeMs;
      if (modified === undefined) return null; // not written yet
      let entry = loaded.get(name);
      if (entry?.modified !== modified) {
        entry = { modified, value: JSON.parse(await readFile(path(name), "utf8")) };
        loaded.set(name, entry);
      }
      return entry!.value as T;
    },
    async write(name, value) {
      await mkdir(folder, { recursive: true });
      // Write beside the file and swap it in, so a crash cannot leave half a file.
      const temporary = `${path(name)}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
      await rename(temporary, path(name));
    },
  };
}
