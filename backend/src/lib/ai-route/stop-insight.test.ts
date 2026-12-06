import { describe, it, expect } from "vitest";
import { fallbackReasoning, stopInsight } from "./fallback";

describe("stopInsight", () => {
  it("uses the opening sentences of the place's description", () => {
    const description = "מעיין קטן בין עצי תאנה, עם בריכה רדודה שמתאימה לילדים. בקיץ יש בו צל רב. הגישה ברגל מהחניון בעשר דקות הליכה, בשביל מסומן ונוח שמתאים גם לעגלות. במקום אין שירותים ואין מים לשתייה.";
    const out = stopInsight({ category: "מעיין", description });
    expect(out.startsWith("מעיין קטן בין עצי תאנה")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(181);
    expect(out).not.toBe(fallbackReasoning("מעיין"));
  });

  it("gives different stops different lines", () => {
    const a = stopInsight({ category: "מעיין", description: "עין א׳: בריכת אבן עתיקה במורד הוואדי, מים קרים כל השנה." });
    const b = stopInsight({ category: "מעיין", description: "עין ב׳: נביעה בצל אקליפטוסים ליד חורבת כפר." });
    expect(a).not.toBe(b);
  });

  it("cuts one long sentence at a word boundary", () => {
    const out = stopInsight({ category: "נחל", description: "מילה ".repeat(80) });
    expect(out.endsWith("…")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(181);
  });

  it("falls back to the category line without a usable description", () => {
    expect(stopInsight({ category: "מעיין", description: "" })).toBe(fallbackReasoning("מעיין"));
    expect(stopInsight({ category: "מעיין", description: "קצר" })).toBe(fallbackReasoning("מעיין"));
  });
});
