import { describe, it, expect } from "vitest";
import { applyTweak, PREVIOUS_AREA, TweakSchema } from "./tweaks";
import type { TripIntent } from "./intent-agent";

const intent: TripIntent = {
  regions: ["galil_u"], styles: ["history"], difficulty: "any", needs_water: false, needs_shade: false, needs_accessible: false,
  date: "2099-01-01", start_time: "08:00", max_stops: 4, anchor: null, search_query_he: "x", language: "he",
};

describe("applyTweak", () => {
  it("leaves the intent alone without a tweak", () => {
    expect(applyTweak(intent, undefined)).toBe(intent);
  });

  it("easier, more water, shorter", () => {
    expect(applyTweak(intent, "easier").difficulty).toBe("easy");
    expect(applyTweak(intent, "more_water")).toMatchObject({ needs_water: true, styles: ["history", "water"] });
    expect(applyTweak({ ...intent, styles: ["water"] }, "more_water").styles).toEqual(["water"]);
    expect(applyTweak(intent, "shorter").max_stops).toBe(3);
    expect(applyTweak({ ...intent, max_stops: 2 }, "shorter").max_stops).toBe(2);
  });

  it("less driving keeps the day around the last plan, unless the text named a place", () => {
    expect(applyTweak(intent, "less_driving", { lat: 33, lng: 35.5 }).anchor).toEqual({ name: PREVIOUS_AREA, lat: 33, lng: 35.5 });
    const named = { ...intent, anchor: { name: "צפת", lat: 32.96, lng: 35.5 } };
    expect(applyTweak(named, "less_driving", { lat: 33, lng: 35.6 }).anchor?.name).toBe("צפת");
    expect(applyTweak(intent, "less_driving", { lat: 48.8, lng: 2.3 }).anchor).toBeNull(); // outside Israel
  });

  it("accepts only known tweaks", () => {
    expect(TweakSchema.safeParse("easier").success).toBe(true);
    expect(TweakSchema.safeParse("cheaper").success).toBe(false);
  });
});
