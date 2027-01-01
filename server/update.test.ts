// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { treeId, unpack } from "./archive";
import { parseBranch, type Run, update } from "./update";

const save = vi.fn(async () => {});
beforeEach(() => {
  save.mockClear();
  vi.stubEnv("VIBE_ARCHIVE", "");
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function installed() {
  const home = mkdtempSync(join(tmpdir(), "vibe-"));
  const root = join(home, ".vibe-apartments", "app");
  mkdirSync(root, { recursive: true });
  return { home, root };
}

test("only names that can be a branch are accepted", () => {
  expect(parseBranch(undefined)).toBe("main");
  expect(parseBranch("claude/some-topic_1.2")).toBe("claude/some-topic_1.2");
  for (const name of ["", "-x", "--upload-pack=x", "../main", "a/../b", "a b", "a;b", "a$(b)", "https://example.com/x", "a//b", "a/"])
    expect(() => parseBranch(name)).toThrow("is not the name of a branch");
});

/** A commit as GitHub serves it, with the files that are hard to get right. Git makes both the archive and the id to compare with. */
function published() {
  const folder = mkdtempSync(join(tmpdir(), "vibe-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd: folder, stdio: "pipe" });
  const files: Record<string, string> = {
    "install.sh": "echo new installer", "install.ps1": "echo new installer", "src/a.ts": "a", "src.txt": "sorts before src/", "src-b/é ü.txt": "", "empty": "",
    [`docs/${"long-name/".repeat(12)}${"x".repeat(120)}.md`]: "a name that needs its own header",
  };
  for (const [name, text] of Object.entries(files)) { mkdirSync(dirname(join(folder, name)), { recursive: true }); writeFileSync(join(folder, name), text); }
  git("init", "-qb", "main");
  git("add", ".");
  git("update-index", "--chmod=+x", "install.sh");
  const target = git("hash-object", "-w", "src/a.ts").toString().trim();
  git("update-index", "--add", "--cacheinfo", `120000,${target},link`);
  git("commit", "-qm", "one");
  const id = (name: string) => git("rev-parse", name).toString().trim();
  return { sha: id("HEAD"), tree: id("HEAD^{tree}"), archive: git("archive", "--format=tar.gz", "--prefix=vibe-main/", "HEAD") };
}

function gitHub({ sha, tree, archive }: ReturnType<typeof published>) {
  const fetched = vi.fn(async (url: string) => url.startsWith("https://api.github.com/") ? Response.json({ sha, commit: { tree: { sha: tree } } }) : new Response(new Uint8Array(archive)));
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

test("an installed copy runs the installer of the newest commit, after a backup and a check of its files", async () => {
  const { home, root } = installed();
  const commit = published();
  const fetched = gitHub(commit);
  for (const windows of [false, true]) {
    let script = "";
    const start = vi.fn<Run>(async (_, args, options) => {
      expect(save).toHaveBeenCalled();
      script = args.at(-1)!;
      expect(readFileSync(script, "utf8")).toBe("echo new installer");
      expect(readFileSync(new URL(options!.env!.VIBE_ARCHIVE)).equals(commit.archive)).toBe(true);
      return 0;
    });
    expect(await update(root, "topic/one", save, { start, home, windows })).toBe(false);
    expect(start.mock.calls[0][0]).toBe(windows ? "powershell" : "sh");
    expect(script).toMatch(windows ? /install\.ps1$/ : /install\.sh$/);
    expect(fetched.mock.calls.slice(-2).map(([url]) => url.replace(/^.*finder-app/, ""))).toEqual(["/commits/heads/topic/one", `/archive/${commit.sha}.tar.gz`]);
    expect(existsSync(script)).toBe(false);
  }
});

test("nothing runs if the download is not exactly the commit", async () => {
  const { home, root } = installed();
  const commit = published();
  const start = vi.fn<Run>(async () => 0);
  const tar = gunzipSync(commit.archive);
  const swap = (from: string | RegExp, to: string) => gzipSync(Buffer.from(tar.toString("latin1").replace(from, to), "latin1"));
  expect(treeId(unpack(commit.archive))).toBe(commit.tree);
  expect(treeId(unpack(swap("echo new", "echo bad")))).not.toBe(commit.tree);
  for (const archive of [swap("echo new", "echo bad"), swap("src.txt", "src.exe"), swap(/(vibe-main\/install\.sh\0+)0000775/, "$10000664"), gzipSync(tar.subarray(0, 3000)),
    gzipSync(Buffer.concat([tar, tar])), swap("comment=", "linkpat="), Buffer.from("<html>"), gzipSync(""), commit.archive.subarray(0, 300)]) {
    gitHub({ ...commit, archive: archive as typeof commit.archive });
    await expect(update(root, undefined, save, { start, home })).rejects.toThrow("not the same as the code on GitHub");
  }
  gitHub({ ...commit, sha: "main" });
  await expect(update(root, undefined, save, { start, home })).rejects.toThrow("doesn't understand");
  expect(start).not.toHaveBeenCalled();
});

test("a missing branch, a busy GitHub or a failed installer is an error", async () => {
  const { home, root } = installed();
  const start = vi.fn<Run>(async () => 1);
  vi.stubGlobal("fetch", async () => new Response("", { status: 422 }));
  await expect(update(root, "gone", save, { start, home })).rejects.toThrow("There is no branch called gone");
  vi.stubGlobal("fetch", async () => new Response("", { status: 403 }));
  await expect(update(root, undefined, save, { start, home })).rejects.toThrow("Try again in an hour");
  expect(start).not.toHaveBeenCalled();
  gitHub(published());
  await expect(update(root, undefined, save, { start, home })).rejects.toThrow("did not finish");
  await expect(update(mkdtempSync(join(tmpdir(), "vibe-")), undefined, save, { start, home })).rejects.toThrow("install line");
});

test("a clone switches branches, catches up, and never overwrites your work", async () => {
  const folder = mkdtempSync(join(tmpdir(), "vibe-"));
  const [origin, clone] = [join(folder, "origin"), join(folder, "clone")];
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  const commit = (cwd: string, text: string) => { writeFileSync(join(cwd, "file"), text); git(cwd, "add", "."); git(cwd, "commit", "-qm", text); };
  mkdirSync(origin);
  git(origin, "init", "-qb", "main");
  commit(origin, "one");
  git(folder, "clone", "-q", "--single-branch", origin, clone);
  git(origin, "switch", "-qc", "topic/new");
  commit(origin, "two");

  const npm: string[] = [];
  const start: Run = async (command, args, options) => {
    if (command === "npm") { npm.push(args[0]); return 0; }
    try { git(options!.cwd!, ...args); return 0; } catch { return 1; }
  };
  const go = (name?: string) => update(clone, name, save, { start });
  const file = () => readFileSync(join(clone, "file"), "utf8");

  expect(await go("topic/new")).toBe(true);
  expect([file(), git(clone, "branch", "--show-current"), ...npm]).toEqual(["two", "topic/new", "ci", "run"]);
  commit(origin, "three");
  await go("topic/new");
  expect(file()).toBe("three");
  await go();
  expect([file(), git(clone, "branch", "--show-current")]).toEqual(["one", "main"]);

  writeFileSync(join(clone, "file"), "mine");
  await expect(go("topic/new")).rejects.toThrow("You changed files");
  expect(file()).toBe("mine");
  commit(clone, "mine");
  git(origin, "switch", "-q", "main");
  commit(origin, "four");
  await expect(go()).rejects.toThrow("has commits that GitHub doesn't");
  expect(file()).toBe("mine");
  await expect(go("nope")).rejects.toThrow("Couldn't get the branch nope");
});
