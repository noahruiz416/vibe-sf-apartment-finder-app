/** A daily notification. iOS does not let apps promise a background download, but it does
 *  deliver this on time, and opening it fetches the day's listings. */
import { LocalNotifications } from "@capacitor/local-notifications";

const ID = 1;

export async function getReminder(): Promise<string | null> {
  // iOS keeps the reminder when notifications are turned off, but never shows it.
  if ((await LocalNotifications.checkPermissions()).display !== "granted") return null;
  const { notifications } = await LocalNotifications.getPending();
  const on = notifications.find((n) => n.id === ID)?.schedule?.on;
  if (on?.hour === undefined) return null;
  return `${String(on.hour).padStart(2, "0")}:${String(on.minute ?? 0).padStart(2, "0")}`;
}

export async function setReminder(time: string | null) {
  await LocalNotifications.cancel({ notifications: [{ id: ID }] });
  if (!time) return;
  const { display } = await LocalNotifications.requestPermissions();
  if (display !== "granted")
    throw new Error("Notifications are off for Vibe. Turn them on in the iPhone's Settings app");
  const [hour, minute] = time.split(":").map(Number);
  await LocalNotifications.schedule({
    notifications: [
      {
        id: ID,
        title: "Today's San Francisco listings",
        body: "Open Vibe to collect what's new.",
        schedule: { on: { hour, minute }, repeats: true },
      },
    ],
  });
}
