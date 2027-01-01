/** JSON files in the data folder, readable only by you because one holds agents' API keys. */
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Storage } from "../src/engine/storage";

const BACKUPS = 5;

/** Copies every file in the data folder to backups/, keeps the last few copies, and returns the new folder. */
export async function backup(folder: string, now = new Date()) {
  const backups = join(folder, "backups");
  const target = join(backups, now.toISOString().replaceAll(":", "-"));
  // Finish the copy before giving it its name, so a folder with a date is always whole.
  const temporary = `${target}.tmp`;
  await mkdir(temporary, { recursive: true, mode: 0o700 });
  try {
    for (const name of await readdir(folder)) if (name.endsWith(".json")) await copyFile(join(folder, name), join(temporary, name));
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
  const whole = (await readdir(backups)).filter((name) => name.endsWith("Z")).sort();
  for (const old of whole.slice(0, -BACKUPS)) await rm(join(backups, old), { recursive: true, force: true });
  return target;
}

/** Removes a file from every backup, or only the entry with this id. Call it after you changed the file itself. */
export async function forget(folder: string, name: string, id?: string) {
  await rm(join(folder, `${name}.damaged.json`), { force: true });
  const backups = join(folder, "backups");
  for (const copy of await readdir(backups).catch(() => [])) {
    await rm(join(backups, copy, `${name}.damaged.json`), { force: true });
    const file = join(backups, copy, `${name}.json`);
    const text = await readFile(file, "utf8").catch(() => null);
    if (text === null) continue;
    let rest: Record<string, unknown> | null = null;
    try {
      if (id !== undefined) {
        const { [id]: _, ...others } = JSON.parse(text);
        rest = others;
      }
    } catch {
      // A damaged copy is of no use, and may still hold the key.
    }
    if (rest) await writeFile(file, JSON.stringify(rest), { mode: 0o600 });
    else await rm(file);
  }
}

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
      const { mtimeMs: modified } = await stat(temporary);
      await rename(temporary, path(name)); // keeps the time, so the next read does not have to parse the file
      loaded.set(name, { modified, value });
    },
  };
}
