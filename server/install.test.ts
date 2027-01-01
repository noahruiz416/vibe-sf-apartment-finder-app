// @vitest-environment node
/** An update replaces the app folder, so these check that the data survives wherever it is. */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, test } from "vitest";
import { dataFolder, keepData } from "./dataFolder";

const temporary = () => mkdtempSync(join(tmpdir(), "vibe-"));
const write = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const ROOT = resolve(import.meta.dirname, "..");

test("an installed copy keeps its data beside the app, and a clone inside it", () => {
  const home = temporary();
  const app = join(home, ".vibe-apartments", "app");
  expect(dataFolder(app, undefined, home)).toBe(join(home, ".vibe-apartments", "data"));
  expect(dataFolder("/code/vibe", undefined, home)).toBe(resolve("/code/vibe/data"));
  expect(dataFolder(app, "~/notes", home)).toBe(join(home, "notes"));
  expect(dataFolder(app, "./data", home)).toBe(join(app, "data"));
  mkdirSync(join(app, "data"), { recursive: true }); // from before
  expect(dataFolder(app, "", home)).toBe(join(app, "data"));
});

test("data inside the app moves along, and a folder that can't is an error", async () => {
  const [old, next] = [temporary(), temporary()];
  write(join(old, "my/data/backups/1/marks.json"), "{}");
  expect(await keepData(old, next, "my/data")).toBe(true);
  expect(existsSync(join(next, "my/data/backups/1/marks.json"))).toBe(true);
  expect(await keepData(old, next, temporary())).toBe(false);
  expect(await keepData(old, next, "nothing/here")).toBe(false);
  await expect(keepData(old, next, ".")).rejects.toThrow("the folder of the app");
  mkdirSync(join(old, "src"));
  mkdirSync(join(next, "src"));
  await expect(keepData(old, next, "src")).rejects.toThrow("belongs to the app");
});

/** Runs the real installer in a home folder of its own. npm only writes a small program in place of the build. */
function setUp() {
  const home = temporary();
  const vibe = join(home, ".vibe-apartments");
  const source = join(temporary(), "vibe-main");
  write(join(source, "package.json"), '{"type":"module"}');
  const archive = join(dirname(source), "vibe.tar.gz");
  execFileSync("tar", ["-czf", archive, "-C", dirname(source), "vibe-main"]);
  const program = `import { existsSync } from "node:fs";
import { keepData } from ${JSON.stringify(join(ROOT, "server/dataFolder.ts"))};
if (existsSync(".env")) throw new Error("run from another folder");
const root = new URL("..", import.meta.url).pathname.replace(/\\/$/, "");
try { process.loadEnvFile(root + "/.env"); } catch {}
if (process.argv[2] === "keep-data") await keepData(process.argv[3], root, process.env.VIBE_DATA_DIR);`;
  write(join(home, "main.js"), program);
  write(join(vibe, "node/bin/node"), `#!/bin/sh\n[ "$1" = --version ] && echo v24.0.0 && exit\nexec "${process.execPath}" "$@"\n`);
  write(join(vibe, "node/bin/npm"), `#!/bin/sh\n[ "$1" = run ] && mkdir -p build && cp "$HOME/main.js" build/main.js\nexit 0\n`);
  for (const name of ["node", "npm"]) chmodSync(join(vibe, "node/bin", name), 0o755);
  const install = () => execFileSync("sh", [join(ROOT, "install.sh")], {
    cwd: home, stdio: "pipe", env: { PATH: process.env.PATH, HOME: home, SHELL: "/bin/sh", VIBE_ARCHIVE: `file://${archive}`, VIBE_NO_START: "1" },
  });
  return { vibe, install, app: join(vibe, "app") };
}

test.skipIf(process.platform === "win32").each([
  ["the example settings", "VIBE_DATA_DIR=./data\n", "data"],
  ["another folder in the app", "VIBE_DATA_DIR=mine/notes\n", "mine/notes"],
  ["no settings", null, "data"],
])("an update keeps data inside the app, with %s", (_, settings, folder) => {
  const { install, app } = setUp();
  install();
  execFileSync("rm", [join(app, ".env")]);
  if (settings) write(join(app, ".env"), settings);
  write(join(app, folder, "marks.json"), '{"a":1}');
  write(join(app, "old.txt"), "");
  install();
  install();
  expect(readFileSync(join(app, folder, "marks.json"), "utf8")).toBe('{"a":1}');
  expect(existsSync(join(app, "old.txt"))).toBe(false);
  expect(existsSync(`${app}.old`)).toBe(false);
}, 30_000);

test.skipIf(process.platform === "win32")("an update that can't keep the data changes nothing, and one that stopped halfway is repaired", () => {
  const { vibe, install, app } = setUp();
  install();
  expect(readFileSync(join(app, ".env"), "utf8")).toBe("VIBE_DATA_DIR=~/.vibe-apartments/data\n");
  write(join(app, ".env"), "VIBE_DATA_DIR=.\n");
  write(join(app, "marks.json"), "{}");
  expect(install).toThrow("Nothing has changed");
  expect(existsSync(join(app, "marks.json"))).toBe(true);
  write(join(app, ".env"), "VIBE_DATA_DIR=data\n");
  renameSync(join(app, "marks.json"), join(vibe, "marks.json"));
  write(join(app, "data/marks.json"), "{}");
  renameSync(app, `${app}.old`);
  install();
  expect(existsSync(join(app, "data/marks.json"))).toBe(true);
}, 30_000);
