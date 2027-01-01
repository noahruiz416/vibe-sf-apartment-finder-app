/** Gets the newest Vibe, or a branch that someone wants you to try. Your data stays. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { treeId, unpack } from "./archive";

const REPOSITORY = "noahruiz416/vibe-sf-apartment-finder-app";
export const MAIN = "main";

/** Runs a program in a folder, showing what it prints, and returns its exit code. */
export type Run = (command: string, args: string[], options?: { cwd?: string; env?: Record<string, string> }) => Promise<number>;

const run: Run = (command, args, { cwd, env } = {}) => new Promise((done, fail) => {
  // On Windows npm is a script, which only a shell can start.
  const shell = command === "npm" && process.platform === "win32";
  spawn(command, args, { cwd, stdio: "inherit", shell, env: { ...process.env, ...env } })
    .on("error", (error: NodeJS.ErrnoException) => fail(error.code === "ENOENT" ? new Error(`Vibe needs ${command} to update. Install it and try again`) : error))
    .on("exit", (code) => done(code ?? 1));
});

/** The name goes into an address and a command, so allow only what branch names use. */
export function parseBranch(name = MAIN): string {
  if (!/^[\w][\w./+-]*$/.test(name) || /\.\.|\/\/|\/$/.test(name)) throw new Error(`"${name}" is not the name of a branch`);
  return name;
}

async function get(url: string, missing: string, accept = "*/*"): Promise<Response> {
  const reply = await fetch(url, { headers: { accept } })
    .catch(() => { throw new Error("Couldn't reach GitHub. Check your internet connection and try again"); });
  if (reply.status === 404 || reply.status === 422) throw new Error(missing);
  if (reply.status === 403 || reply.status === 429) throw new Error("GitHub allows only some requests each hour from your network. Try again in an hour");
  if (!reply.ok) throw new Error(`GitHub answered with an error (${reply.status}). Try again in a few minutes`);
  return reply;
}

/** The newest commit of a branch: its archive, and the installer in it. Nothing runs unless the files are those of the commit. */
async function download(branch: string, file: string) {
  const missing = `There is no branch called ${branch}. It may have been merged, so try: vibe update`;
  const name = branch.split("/").map(encodeURIComponent).join("/");
  const { sha, commit } = await (await get(`https://api.github.com/repos/${REPOSITORY}/commits/heads/${name}`, missing, "application/vnd.github+json")).json() as
    { sha: string; commit: { tree: { sha: string } } };
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("GitHub gave an answer that Vibe doesn't understand. Try again in a few minutes");
  const archive = new Uint8Array(await (await get(`https://github.com/${REPOSITORY}/archive/${sha}.tar.gz`, missing)).arrayBuffer());
  let files: ReturnType<typeof unpack> | null = null;
  try { files = unpack(archive); } catch { /* the same message as for other files */ }
  const installer = files?.get(file);
  if (!files || !installer || treeId(files) !== commit.tree.sha) throw new Error("The download is not the same as the code on GitHub, so nothing was changed. Try again in a few minutes");
  return { sha, archive, installer: installer.data };
}

/** A copy made by the install line. The installer builds the new version first, so a failure leaves the old one. */
async function reinstall(root: string, branch: string, start: Run, windows: boolean) {
  const file = windows ? "install.ps1" : "install.sh";
  const env: Record<string, string> = {};
  let script = join(root, file);
  let folder: string | null = null;
  try {
    // For tests, VIBE_ARCHIVE is another address for the code. The installer that is already here then fetches it.
    if (!process.env.VIBE_ARCHIVE) {
      const { sha, archive, installer } = await download(branch, file);
      console.log(`Checked the download. This is commit ${sha.slice(0, 7)}: https://github.com/${REPOSITORY}/commit/${sha}`);
      folder = await mkdtemp(join(tmpdir(), "vibe-update-"));
      script = join(folder, file);
      await writeFile(script, installer);
      await writeFile(join(folder, "vibe.tar.gz"), archive);
      env.VIBE_ARCHIVE = pathToFileURL(join(folder, "vibe.tar.gz")).href;
    }
    const code = windows
      ? await start("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script], { env })
      : await start("sh", [script], { env });
    if (code) throw new Error("The update did not finish. The message above says why");
  } finally {
    if (folder) await rm(folder, { recursive: true, force: true });
  }
}

/** A clone of the repository. Git refuses to overwrite work of your own, and so does this. */
async function pull(root: string, branch: string, start: Run) {
  const git = (...args: string[]) => start("git", args, { cwd: root });
  if (await git("diff", "--quiet", "HEAD")) throw new Error("You changed files in this folder. Commit or stash them, then update again");
  if (await git("fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`)) throw new Error(`Couldn't get the branch ${branch}. Check its name and your internet connection`);
  const exists = !(await git("show-ref", "--verify", "--quiet", `refs/heads/${branch}`));
  if (await git("switch", ...(exists ? [branch] : ["-c", branch, `origin/${branch}`]))) throw new Error(`Git couldn't switch to ${branch}. The message above says why`);
  if (exists && await git("merge", "--ff-only", `origin/${branch}`)) throw new Error(`Your copy of ${branch} has commits that GitHub doesn't, so Vibe left it alone`);
  for (const args of [["ci", "--no-audit", "--no-fund"], ["run", "build"]])
    if (await start("npm", args, { cwd: root })) throw new Error("The new code is here, but its setup failed. The message above says why");
}

/** Returns whether this copy is a clone. `save` makes a backup first, because another branch may store things differently. */
export async function update(root: string, name: string | undefined, save: () => Promise<unknown>, { start = run, home = homedir(), windows = process.platform === "win32" } = {}): Promise<boolean> {
  const branch = parseBranch(name);
  const clone = existsSync(join(root, ".git"));
  if (!clone && resolve(root) !== resolve(home, ".vibe-apartments", "app")) throw new Error("Vibe can only update a copy that came from the install line or from git clone. Run the install line in the README instead");
  await save();
  console.log(`Getting Vibe from the branch ${branch}...`);
  await (clone ? pull(root, branch, start) : reinstall(root, branch, start, windows));
  if (branch !== MAIN) console.log(`You are now trying the branch ${branch}. To go back to the normal version, run: ${clone ? "npm run update" : "vibe update"}`);
  return clone;
}
