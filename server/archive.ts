/** Checks that a download from GitHub has exactly the files of one commit. */
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

export interface ArchiveFile { mode: "100644" | "100755" | "120000"; data: Buffer }

/** The files in a .tar.gz, without the folder that GitHub puts around them. The installer unpacks the archive with `tar`,
 * so anything that `tar` could read in another way than this is an error. */
export function unpack(archive: Uint8Array): Map<string, ArchiveFile> {
  const tar = gunzipSync(archive, { maxOutputLength: 500_000_000 });
  const files = new Map<string, ArchiveFile>();
  const text = (from: number, length: number) => tar.toString("utf8", from, from + length).replace(/\0[^]*$/, "");
  let long: Record<string, string> = {}; // names that are too long for the normal header come in one of their own
  let at = 0;
  while (at + 512 <= tar.length && tar[at]) {
    const size = Number.parseInt(text(at + 124, 12), 8);
    const type = text(at + 156, 1) || "0";
    const body = at + 512;
    if (!Number.isInteger(size) || size < 0 || body + size > tar.length || tar.toString("latin1", at + 257, at + 263) !== "ustar\0") throw new Error("damaged archive");
    const prefix = text(at + 345, 155);
    const name = long.path ?? (prefix ? `${prefix}/` : "") + text(at, 100);
    const inside = name.slice(name.indexOf("/") + 1);
    if (type === "x" || type === "g") {
      long = {};
      for (let i = body; i < body + size;) { // each line is "length key=value"
        const length = Number.parseInt(text(i, 20), 10);
        if (!(length > 0)) throw new Error("damaged archive");
        const line = tar.toString("utf8", i, i + length - 1).replace(/^\d+ /, "");
        const key = line.slice(0, line.indexOf("="));
        if (!(type === "g" ? ["comment"] : ["path", "linkpath"]).includes(key)) throw new Error("damaged archive");
        if (type === "x") long[key] = line.slice(key.length + 1);
        i += length;
      }
    } else {
      if (type === "0" || type === "2") {
        if (files.has(inside)) throw new Error("damaged archive");
        files.set(inside, type === "2"
          ? { mode: "120000", data: Buffer.from(long.linkpath ?? text(at + 157, 100)) }
          : { mode: Number.parseInt(text(at + 100, 8), 8) & 0o100 ? "100755" : "100644", data: tar.subarray(body, body + size) });
      } else if (type !== "5") throw new Error("damaged archive");
      long = {};
    }
    at = body + Math.ceil(size / 512) * 512;
  }
  if (!at || tar.subarray(at).some((byte) => byte)) throw new Error("damaged archive"); // something after the end
  return files;
}

/** The id that Git gives to a folder with these files. It changes if any name, content or mode does. */
export function treeId(files: Map<string, ArchiveFile>): string {
  const folders = new Map<string, Map<string, ArchiveFile>>();
  const entries: { sort: string; line: Buffer }[] = [];
  const add = (mode: string, name: string, id: string) =>
    entries.push({ sort: mode === "40000" ? `${name}/` : name, line: Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(id, "hex")]) });
  for (const [path, file] of files) {
    const slash = path.indexOf("/");
    if (slash < 0) { add(file.mode, path, gitId("blob", file.data)); continue; }
    const folder = path.slice(0, slash);
    if (!folders.has(folder)) folders.set(folder, new Map());
    folders.get(folder)!.set(path.slice(slash + 1), file);
  }
  for (const [name, inside] of folders) add("40000", name, treeId(inside));
  entries.sort((a, b) => Buffer.compare(Buffer.from(a.sort), Buffer.from(b.sort)));
  return gitId("tree", Buffer.concat(entries.map((e) => e.line)));
}

const gitId = (type: string, data: Buffer) => createHash("sha1").update(`${type} ${data.length}\0`).update(data).digest("hex");
