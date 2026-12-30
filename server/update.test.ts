// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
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

test("an installed copy runs the installer of the branch, after a backup", async () => {
  const { home, root } = installed();
  const fetched = vi.fn(async (_: string) => new Response("echo new installer"));
  vi.stubGlobal("fetch", fetched);
  for (const windows of [false, true]) {
    let script = "";
    const start = vi.fn<Run>(async (_, args) => {
      expect(save).toHaveBeenCalled();
      script = args.at(-1)!;
      expect(readFileSync(script, "utf8")).toBe("echo new installer");
      return 0;
    });
    expect(await update(root, "topic/one", save, { start, home, windows })).toBe(false);
    expect(start.mock.calls[0][0]).toBe(windows ? "powershell" : "sh");
    expect(start.mock.calls[0][2]!.env!.VIBE_ARCHIVE).toMatch(/\/archive\/refs\/heads\/topic\/one\.tar\.gz$/);
    expect(fetched.mock.lastCall![0]).toMatch(windows ? /refs\/heads\/topic\/one\/install\.ps1$/ : /refs\/heads\/topic\/one\/install\.sh$/);
    expect(existsSync(script)).toBe(false);
  }
});

test("a missing branch or a failed installer is an error", async () => {
  const { home, root } = installed();
  const start = vi.fn<Run>(async () => 1);
  vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
  await expect(update(root, "gone", save, { start, home })).rejects.toThrow("There is no branch called gone");
  expect(start).not.toHaveBeenCalled();
  vi.stubGlobal("fetch", async () => new Response("exit 1"));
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
