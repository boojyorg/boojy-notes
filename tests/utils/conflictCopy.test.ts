import { describe, expect, it } from "vitest";
import { conflictCopyTitle, deviceName } from "../../src/utils/conflictCopy";

const phone = (model: string, rest = " Build/CP3A.1; wv) AppleWebKit/537.36") =>
  deviceName(`Mozilla/5.0 (Linux; Android 17; ${model}${rest}`, true);

describe("deviceName", () => {
  it("is the phone's model, where that is a name", () => {
    expect(phone("Pixel 8a")).toBe("Pixel 8a");
    expect(phone("Pixel 10 Pro Fold")).toBe("Pixel 10 Pro Fold");
    expect(phone("moto g84 5G")).toBe("moto g84 5G");
    expect(phone("Pixel 8a", ") AppleWebKit/537.36")).toBe("Pixel 8a");
  });

  it("is the make, or just Phone, where the model is a code", () => {
    expect(phone("SM-A546B")).toBe("Samsung");
    expect(phone("SAMSUNG SM-S921B")).toBe("Samsung");
    for (const code of [
      "CPH2581",
      "2201116SG",
      "K",
      "sdk_gphone64_arm64",
      "A: b/c",
      "A very long name indeed",
    ])
      expect(phone(code), code).toBe("Phone");
    expect(deviceName("", true)).toBe("Phone");
  });

  it("is the kind of computer", () => {
    expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", false)).toBe("Mac");
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", false)).toBe("Windows");
    expect(deviceName("Mozilla/5.0 (X11; Linux x86_64)", false)).toBe("Linux");
  });
});

describe("conflictCopyTitle", () => {
  it("names the copy after the note and the device", () => {
    expect(conflictCopyTitle("Shopping list", "Pixel 8a")).toBe("Shopping list (Pixel 8a version)");
    expect(conflictCopyTitle("", "Mac")).toBe("Untitled (Mac version)");
  });

  it("never says the same device twice: the name is taken, so a number follows", () => {
    expect(conflictCopyTitle("Plan (Mac version)", "Mac")).toBe("Plan (Mac version)");
    expect(conflictCopyTitle("Plan (Mac version)", "Windows")).toBe(
      "Plan (Mac version) (Windows version)",
    );
  });
});
