/** Runs a refresh once a day through launchd (macOS) or cron (Linux), even with Vibe closed. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const LABEL = "app.vibe.refresh";
const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const xml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export function parseTime(text: string) {
  const [, hour, minute] = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text) ?? [];
  if (!hour) throw new Error("Use a 24-hour time, such as 07:00");
  return { hour: Number(hour), minute: Number(minute) };
}
type Time = ReturnType<typeof parseTime>;

export function cronLine({ hour, minute }: Time, command: string[], log: string) {
  // cron reads % as a line break unless it is escaped
  const line = `${command.map(quote).join(" ")} >> ${quote(log)} 2>&1`.replaceAll("%", "\\%");
  return `${minute} ${hour} * * * ${line} # ${LABEL}`;
}

/** If the Mac is asleep at this time, launchd runs the job when it wakes. */
export const plist = ({ hour, minute }: Time, command: string[], log: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array>${command.map((part) => `<string>${xml(part)}</string>`).join("")}</array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`;

/** Homebrew keeps each version of Node in its own folder and deletes it on upgrade, but links to the current one. */
export const lastingNode = (path: string) => path.replace(/\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/, "/opt/$1/bin/node");

/** Replaces any earlier job. `null` only removes it. */
export function setDaily(time: Time | null, command: string[], log: string) {
  mkdirSync(dirname(log), { recursive: true });
  if (process.platform === "darwin") {
    const file = join(homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
    const domain = `gui/${process.getuid!()}`;
    spawnSync("launchctl", ["bootout", `${domain}/${LABEL}`]);
    rmSync(file, { force: true });
    if (!time) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, plist(time, command, log));
    execFileSync("launchctl", ["bootstrap", domain, file]);
  } else if (process.platform === "linux") {
    const { status, stdout, stderr, error } = spawnSync("crontab", ["-l"], { encoding: "utf8" });
    if (error && (error as { code?: string }).code === "ENOENT") throw new Error("This needs cron. Install it, for example with: sudo apt install cron");
    if (error || (status && !/no crontab/i.test(stderr))) throw error ?? new Error(stderr.trim());
    const lines = (stdout.trimEnd() ? stdout.trimEnd().split("\n") : []).filter((line) => !line.endsWith(`# ${LABEL}`));
    if (time) lines.push(cronLine(time, command, log));
    execFileSync("crontab", ["-"], { input: lines.map((line) => `${line}\n`).join("") });
  } else {
    throw new Error(`Only macOS and Linux are supported. Schedule this yourself: ${command.join(" ")}`);
  }
}
