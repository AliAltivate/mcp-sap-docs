/**
 * Regression test: sap_help_fetch_url must not leak credentials, signed query
 * strings, or fragments into logs or error messages.
 *
 * fetch is mocked — no network.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import { redactUrlForLog } from "../src/lib/logger.js";
import { getSapHelpContentByUrl } from "../src/lib/sapHelp.js";

afterEach(() => vi.unstubAllGlobals());

describe("redactUrlForLog", () => {
  it("drops userinfo, query and fragment", () => {
    const redacted = redactUrlForLog(
      "https://user:secret@help.sap.com/docs/P/D/F.html?version=1&token=abc#frag"
    );
    expect(redacted).toBe("https://help.sap.com/docs/P/D/F.html");
    expect(redacted).not.toContain("secret");
    expect(redacted).not.toContain("token");
    expect(redacted).not.toContain("abc");
    expect(redacted).not.toContain("frag");
  });

  it("returns a placeholder for an unparseable URL", () => {
    expect(redactUrlForLog("not a url")).toBe("[invalid url]");
  });

  it("redacts non-http(s) schemes", () => {
    expect(redactUrlForLog("javascript:alert(1)")).toBe("javascript:[redacted]");
  });
});

describe("getSapHelpContentByUrl error messages", () => {
  it("does not leak credentials or query tokens for a non-SAP host", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network must not be called");
    }));

    let message = "";
    try {
      await getSapHelpContentByUrl(
        "https://user:secret@evil.example.com/docs/a/b/c.html?token=abc"
      );
      throw new Error("expected rejection");
    } catch (error) {
      message = String(error);
    }

    expect(message).toContain("evil.example.com");
    expect(message).not.toContain("secret");
    expect(message).not.toContain("token=abc");
  });

  it("does not leak the query string for a non-/docs path", async () => {
    let message = "";
    try {
      await getSapHelpContentByUrl("https://help.sap.com/nope?token=abc");
      throw new Error("expected rejection");
    } catch (error) {
      message = String(error);
    }

    expect(message).not.toContain("token=abc");
  });
});
