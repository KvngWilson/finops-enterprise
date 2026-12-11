import { describe, expect, it } from "vitest";
import { cash, cents } from "../app/operations/model";
describe("operational money presentation", () => {
  it("converts decimal amounts exactly", () => {
    expect(cents("12.34")).toBe(1234);
    expect(() => cents("12.345")).toThrow();
    expect(() => cents("90071992547410")).toThrow();
  });
  it("formats signed minor units", () => {
    expect(cash(-1234, "CAD")).toBe("CAD -12.34");
    expect(cash(NaN, "CAD")).toBe("Unavailable");
  });
});
