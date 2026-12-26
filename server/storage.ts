/** JSON files in the data folder, readable only by you because one holds agents' API keys. */
import { randomUUID } from "node:crypto";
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
        const text = await readFile(path(name), "utf8");
        let value: unknown = null;
        try {
          value = JSON.parse(text);
        } catch {
          // Better to carry on without one file than not at all. Keep it, in case it can be repaired.
          console.error(`${path(name)} is damaged. Vibe moved it to ${name}.damaged.json and starts that file over.`);
          await rename(path(name), path(`${name}.damaged`));
        }
        entry = { modified, value };
        loaded.set(name, entry);
      }
      return entry!.value as T;
    },
    async write(name, value) {
      await mkdir(folder, { recursive: true });
      // Write beside the file and swap it in, so a crash cannot leave half a file.
      const temporary = `${path(name)}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
      await rename(temporary, path(name));
    },
  };
}
