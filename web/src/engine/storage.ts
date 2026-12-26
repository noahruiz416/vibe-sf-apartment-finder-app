/** Small JSON files in the app's private storage. (In a browser, the plugin uses IndexedDB.) */
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";

export interface Storage {
  read<T>(name: string): Promise<T | null>;
  write(name: string, value: unknown): Promise<void>;
}

const path = (name: string) => `vibe/${name}.json`;

export const deviceStorage: Storage = {
  async read<T>(name: string) {
    try {
      const file = await Filesystem.readFile({
        path: path(name),
        directory: Directory.Library,
        encoding: Encoding.UTF8,
      });
      return JSON.parse(file.data as string) as T;
    } catch {
      return null; // first run, or an unreadable file: start fresh
    }
  },
  async write(name, value) {
    await Filesystem.writeFile({
      path: path(name),
      directory: Directory.Library,
      encoding: Encoding.UTF8,
      recursive: true,
      data: JSON.stringify(value),
    });
  },
};
