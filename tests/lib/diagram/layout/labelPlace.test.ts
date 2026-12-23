import { describe, expect, it } from "vitest";
import { LABEL_PLACES, labelCentre, placeLabelAt } from "@/lib/diagram/layout/labelPlace";

const box = { width: 160, height: 80 };
const name = { width: 40, height: 16 };

describe("placeLabelAt", () => {
  it("finds every place again from where it puts the name", () => {
    for (const { value } of LABEL_PLACES) {
      expect(placeLabelAt(labelCentre(value, box, name), box, name), value).toEqual({
        labelPlace: value === "center" ? undefined : value,
        labelOffset: undefined,
      });
    }
  });

  it("goes exactly to a place when near it, and keeps the distance otherwise", () => {
    expect(placeLabelAt({ x: 84, y: 37 }, box, name, { snap: 6 })).toEqual({ labelPlace: undefined, labelOffset: undefined });
    expect(placeLabelAt({ x: 84, y: 37 }, box, name)).toEqual({ labelPlace: undefined, labelOffset: { x: 4, y: -3 } });
    expect(placeLabelAt({ x: 100, y: 120 }, box, name, { snap: 6 })).toEqual({ labelPlace: "outside-bottom", labelOffset: { x: 20, y: 24 } });
  });

  it("goes beside the side it is farthest past", () => {
    expect(placeLabelAt({ x: -50, y: -10 }, box, name).labelPlace).toBe("outside-left");
    expect(placeLabelAt({ x: 170, y: 140 }, box, name).labelPlace).toBe("outside-bottom");
  });

  it("stays in the middle across when the name is as wide as the box", () => {
    expect(placeLabelAt({ x: 80, y: 12 }, box, { width: 152, height: 16 }).labelPlace).toBe("top");
  });
});
