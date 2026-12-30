/** The buttons that save a copy and stop the server. Only the web app has a server to control. */
export interface ControlApi {
  /** Copies your data and returns the folder that holds the copy. */
  saveProgress(): Promise<string>;
  /** Finishes any save in progress, then ends the server. */
  stopServer(): Promise<void>;
}
export const CONTROL_METHODS = ["saveProgress", "stopServer"] as const satisfies (keyof ControlApi)[];
