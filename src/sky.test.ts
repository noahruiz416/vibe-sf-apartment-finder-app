import { expect, test } from "vitest";
import { sky } from "./sky";

test("the sky follows the sun over San Francisco", () => {
  const winter = (time: string) => sky(new Date(`2030-12-21T${time}-08:00`)); // sun up 7:21 to 16:54
  expect(["03:00", "07:25", "12:00", "16:50", "19:00", "23:59"].map(winter)).toEqual(["night", "dawn", "day", "dusk", "night", "night"]);
  const summer = (time: string) => sky(new Date(`2030-06-21T${time}-07:00`)); // sun up 5:48 to 20:35
  expect(["03:00", "05:50", "13:00", "19:00", "20:30", "22:30"].map(summer)).toEqual(["night", "dawn", "day", "day", "dusk", "night"]);
});
