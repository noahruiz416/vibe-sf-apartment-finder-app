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

export const deviceStorage: Storage = {
  async read<T>(name: string) {
    if (!loaded.has(name)) {
      const file = await Filesystem.readFile(place(name)).catch(() => null); // null on the first run
      if (!loaded.has(name)) loaded.set(name, file && JSON.parse(file.data as string));
    }
    return loaded.get(name) as T | null;
  },
  async write(name, value) {
    loaded.set(name, value);
    await Filesystem.writeFile({ ...place(name), recursive: true, data: JSON.stringify(value) });
  },
};
