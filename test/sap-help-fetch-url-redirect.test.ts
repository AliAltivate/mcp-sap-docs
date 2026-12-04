/**
 * Regression test: getSapHelpContentByUrl must cope with help.sap.com's
 * deliverableMetadata redirect responses (HTTP 200, body {data:{redirect}}),
 * which previously surfaced as "Missing metadata fields (deliverable_id / buildNo / file_path)".
 *
 * fetch is mocked — no network.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import { getSapHelpContentByUrl } from "../src/lib/sapHelp.js";

const META = "/http.svc/deliverableMetadata";
const PAGE = "/http.svc/pagecontent";

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

const fullMetadata = (filePath: string) => json({ status: "OK", data: { deliverable: { id: 1, buildNo: 2 }, filePath } });
const page = json({ status: "OK", data: { currentPage: { t: "Real Page" }, body: "<p>Hello</p>" } });

/** Install a fetch mock answering metadata calls in order and recording their query params. */
function mockFetch(metadataReplies: Response[]) {
  const metadataCalls: URLSearchParams[] = [];
  const fetchMock = vi.fn(async (input: string | URL) => {
    const u = new URL(String(input));
    if (u.pathname === META) {
      metadataCalls.push(u.searchParams);
      const reply = metadataReplies.shift();
      if (!reply) throw new Error("unexpected extra metadata call");
      return reply;
    }
    if (u.pathname === PAGE) return page.clone();
    throw new Error("unexpected fetch " + u.href);
  });
  vi.stubGlobal("fetch", fetchMock);
  return metadataCalls;
}

afterEach(() => vi.unstubAllGlobals());

describe("getSapHelpContentByUrl — URL host validation", () => {
  it("rejects a non-SAP-Help host before fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(getSapHelpContentByUrl("https://example.org/docs/A/B/C.html")).rejects.toThrow(/Invalid SAP Help URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renders tables and fenced code from pagecontent HTML", async () => {
    const body = "<table><tr><th>Col A</th><th>Col B</th></tr><tr><td>1</td><td>2</td></tr></table><pre><code>line1\n  line2</code></pre>";
    const fetchMock = vi.fn(async (input: string | URL) => {
      const u = new URL(String(input));
      if (u.pathname === META) return fullMetadata("t.html");
      if (u.pathname === PAGE) return json({ status: "OK", data: { currentPage: { t: "Styled" }, body } });
      throw new Error("unexpected fetch " + u.href);
    });
    vi.stubGlobal("fetch", fetchMock);
    const text = await getSapHelpContentByUrl("https://help.sap.com/docs/PROD/deliv/t.html");
    expect(text).toMatch(/\|\s*Col A\s*\|\s*Col B\s*\|/);
    expect(text).toContain("line1\n  line2");
    expect(text).toContain("```");
  });
});

describe("getSapHelpContentByUrl — metadata redirects", () => {
  it("sends the URL's ?version= instead of LATEST", async () => {
    const calls = mockFetch([fullMetadata("t.html")]);
    const text = await getSapHelpContentByUrl("https://help.sap.com/docs/PROD/deliv/t.html?version=2022.000");
    expect(calls[0].get("version")).toBe("2022.000");
    expect(text).toContain("Real Page");
  });

  it("defaults to LATEST when the URL has no version", async () => {
    const calls = mockFetch([fullMetadata("t.html")]);
    await getSapHelpContentByUrl("https://help.sap.com/docs/PROD/deliv/t.html");
    expect(calls[0].get("version")).toBe("LATEST");
  });

  it("follows one moved-deliverable redirect that keeps the topic", async () => {
    const calls = mockFetch([
      json({ status: "OK", data: { redirect: "/docs/SAP_ERP/newdeliv/t.html?locale=en-US&state=PRODUCTION&version=6.18.latest" } }),
      fullMetadata("t.html"),
    ]);
    const text = await getSapHelpContentByUrl("https://help.sap.com/docs/SAP_ERP/olddeliv/t.html");
    expect(calls).toHaveLength(2);
    expect(calls[1].get("product_url")).toBe("SAP_ERP");
    expect(calls[1].get("deliverable_url")).toBe("newdeliv");
    expect(calls[1].get("topic_url")).toBe("t.html");
    expect(calls[1].get("version")).toBe("6.18.latest");
    expect(text).toContain("Hello");
  });

  it("throws a version hint on a landing-page redirect (no topic)", async () => {
    mockFetch([json({ status: "OK", data: { redirect: "/docs/PROD/deliv?locale=en-US&version=2025.002" } })]);
    await expect(getSapHelpContentByUrl("https://help.sap.com/docs/PROD/deliv/t.html")).rejects.toThrow(
      /could not find this page in version "LATEST".*landing page https:\/\/help\.sap\.com\/docs\/PROD\/deliv/
    );
  });

  it("refuses a redirect that swaps a pinned version for another release", async () => {
    const calls = mockFetch([json({ status: "OK", data: { redirect: "/docs/PROD/d2/t.html?version=2025.002" } })]);
    await expect(getSapHelpContentByUrl("https://help.sap.com/docs/PROD/d1/t.html?version=2023.001")).rejects.toThrow(
      /no page for version "2023\.001".*redirected to version "2025\.002"/
    );
    expect(calls).toHaveLength(1);
  });

  it("follows a redirect that keeps the pinned version", async () => {
    const calls = mockFetch([json({ status: "OK", data: { redirect: "/docs/PROD/d2/t.html?version=2023.001" } }), fullMetadata("t.html")]);
    await getSapHelpContentByUrl("https://help.sap.com/docs/PROD/d1/t.html?version=2023.001");
    expect(calls[1].get("deliverable_url")).toBe("d2");
    expect(calls[1].get("version")).toBe("2023.001");
  });

  it("treats ?version=LATEST as unpinned and follows the redirect", async () => {
    const calls = mockFetch([json({ status: "OK", data: { redirect: "/docs/SAP_ERP/d2/t.html?version=6.18.latest" } }), fullMetadata("t.html")]);
    await getSapHelpContentByUrl("https://help.sap.com/docs/SAP_ERP/d1/t.html?version=LATEST");
    expect(calls[1].get("version")).toBe("6.18.latest");
  });

  it("stops after one hop when redirected again", async () => {
    const calls = mockFetch([
      json({ status: "OK", data: { redirect: "/docs/PROD/d2/t.html" } }),
      json({ status: "OK", data: { redirect: "/docs/PROD/d3/t.html" } }),
    ]);
    await expect(getSapHelpContentByUrl("https://help.sap.com/docs/PROD/d1/t.html")).rejects.toThrow(/redirected twice/);
    expect(calls).toHaveLength(2);
  });
});
