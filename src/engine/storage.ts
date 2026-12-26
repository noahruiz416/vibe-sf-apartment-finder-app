/** Small JSON files in the iPhone app's private storage. The server has its own in server/. */
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";

/** `read` returns the same object until the file changes. Treat it as read-only. */
export interface Storage {
  read<T>(name: string): Promise<T | null>;
  write(name: string, value: unknown): Promise<void>;
}

const place = (name: string) => ({
  path: `vibe/${name}.json`,
  directory: Directory.Library,
  encoding: Encoding.UTF8 as const,
});
const loaded = new Map<string, unknown>();
let writing: Promise<unknown> = Promise.resolve();

const open = async (name: string) => {
  const file = await Filesystem.readFile(place(name));
  return JSON.parse(file.data as string);
};

export const deviceStorage: Storage = {
  async read<T>(name: string) {
    if (!loaded.has(name)) {
      // The new copy is only left over if iOS closed the app halfway through a save. Neither exists on the first run.
      const value = await open(name).catch(() => open(`${name}.new`)).catch(() => null);
      if (!loaded.has(name)) loaded.set(name, value);
    }
    return loaded.get(name) as T | null;
  },
  async write(name, value) {
    loaded.set(name, value);
    const data = JSON.stringify(value);
    const save = async () => {
      // Finish the new copy before touching the old one, so there is always a whole file.
      const { path: from, directory, encoding } = place(`${name}.new`);
      const { path: to } = place(name);
      await Filesystem.writeFile({ path: from, directory, encoding, recursive: true, data });
      await Filesystem.deleteFile({ path: to, directory }).catch(() => {}); // the first save has nothing to replace
      await Filesystem.rename({ from, to, directory, toDirectory: directory });
    };
    const saved = writing.then(save);
    writing = saved.catch(() => {});
    await saved;
  },
};
