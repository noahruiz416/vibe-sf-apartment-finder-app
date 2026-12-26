import { expect, test, vi } from "vitest";

const files = new Map<string, string>();
let dies = "";
vi.mock("@capacitor/filesystem", () => {
  const step = (name: string) => {
    if (dies === name) throw new Error("closed by iOS");
  };
  const take = (path: string) => {
    if (!files.has(path)) throw new Error("no file");
    return files.get(path)!;
  };
  return {
    Directory: { Library: "LIBRARY" }, Encoding: { UTF8: "utf8" },
    Filesystem: {
      readFile: async ({ path }: { path: string }) => ({ data: take(path) }),
      writeFile: async ({ path, data }: { path: string; data: string }) => {
        files.set(path, data.slice(0, 5)); // the first half, if we get no further
        step("write");
        files.set(path, data);
      },
      deleteFile: async ({ path }: { path: string }) => void (take(path), files.delete(path)),
      rename: async ({ from, to }: { from: string; to: string }) => {
        step("rename");
        if (files.has(to)) throw new Error("already exists");
        files.set(to, take(from));
        files.delete(from);
      },
    },
  };
});
/** As if the app had just been opened. */
const reopened = async () => {
  vi.resetModules();
  return (await import("./storage")).deviceStorage;
};

test("closing the app during a save never loses what was saved", async () => {
  let storage = await reopened();
  expect(await storage.read("marks")).toBeNull();
  await Promise.all([storage.write("marks", { saved: 1 }), storage.write("marks", { saved: 2 })]);
  expect(await (await reopened()).read("marks")).toEqual({ saved: 2 });

  dies = "write";
  await expect(storage.write("marks", { saved: 3 })).rejects.toThrow();
  storage = await reopened();
  expect(await storage.read("marks")).toEqual({ saved: 2 });

  dies = "rename";
  await expect(storage.write("marks", { saved: 4 })).rejects.toThrow();
  storage = await reopened();
  expect(await storage.read("marks")).toEqual({ saved: 4 });

  dies = "";
  await storage.write("marks", { saved: 5 });
  expect(await (await reopened()).read("marks")).toEqual({ saved: 5 });
});
