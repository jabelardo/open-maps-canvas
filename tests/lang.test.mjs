import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = lang => JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), "utf8"));

/** Every key of a nested object, as dotted paths. */
function keysOf(object, prefix = "") {
  return Object.entries(object).flatMap(([key, value]) =>
    value && typeof value === "object" ? keysOf(value, `${prefix}${key}.`) : [`${prefix}${key}`]
  );
}

describe("languages", () => {
  it("has every English string in Spanish too, and no other", () => {
    expect(keysOf(read("es")).sort()).toEqual(keysOf(read("en")).sort());
  });
});
