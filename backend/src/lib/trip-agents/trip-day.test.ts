import { describe, it, expect } from "vitest";
import { dayForStart } from "./trip-day";
import { resolveTripDay } from "./wizard";

// 2026-12-06 in Israel (UTC+2 in winter).
const at = (hhmm: string) => new Date(`2026-12-06T${hhmm}:00+02:00`);
const req = { date: null, dayStart: "09:00", dayEnd: "16:00" };

describe("resolveTripDay", () => {
  it("keeps the form's hours when the start is still ahead", () => {
    expect(resolveTripDay(req, at("07:40"))).toEqual({ date: "2026-12-06", dayStart: "09:00", dayEnd: "16:00", notice: null });
  });

  it("starts at the next quarter hour when the start already passed", () => {
    const day = resolveTripDay(req, at("11:07"));
    expect(day).toMatchObject({ date: "2026-12-06", dayStart: "11:15", dayEnd: "16:00" });
    expect(day.notice).toContain("11:15");
  });

  it("moves to tomorrow with the asked hours when under two hours are left (the 20:09 case)", () => {
    const day = resolveTripDay(req, at("20:09"));
    expect(day).toMatchObject({ date: "2026-12-07", dayStart: "09:00", dayEnd: "16:00" });
    expect(day.notice).toContain("למחר");
  });

  it("leaves a future date alone", () => {
    expect(resolveTripDay({ ...req, date: "2026-12-10" }, at("20:09"))).toMatchObject({ date: "2026-12-10", dayStart: "09:00", notice: null });
  });

  it("treats a past date as today", () => {
    expect(resolveTripDay({ ...req, date: "2026-12-01" }, at("10:00"))).toMatchObject({ date: "2026-12-06", dayStart: "10:00" });
  });

  it("rolls the month over", () => {
    expect(resolveTripDay(req, new Date("2026-12-31T21:00:00+02:00")).date).toBe("2027-01-01");
  });
});

describe("dayForStart", () => {
  it("keeps the exact time: today while it is ahead or just passed, else tomorrow, and says so", () => {
    expect(dayForStart("09:00", at("08:00"))).toEqual({ date: "2026-12-06", notice: null });
    expect(dayForStart("09:00", at("09:40"))).toEqual({ date: "2026-12-06", notice: null });
    expect(dayForStart("09:00", at("20:00"))).toMatchObject({ date: "2026-12-07" });
    expect(dayForStart("09:00", at("20:00")).notice).toContain("למחר");
  });
});
