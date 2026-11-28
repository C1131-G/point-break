"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  checkGitHubRelease,
  isNewerVersion,
  normalizeRepository,
} = require("./update-check.cjs");

test("repository input is constrained to GitHub owner/repo", () => {
  assert.equal(
    normalizeRepository("https://github.com/C1131-G/point-break.git"),
    "C1131-G/point-break"
  );
  assert.throws(() => normalizeRepository("https://example.com/owner/repo"));
  assert.throws(() => normalizeRepository("owner/../repo"));
});

test("compares stable release versions numerically", () => {
  assert.equal(isNewerVersion("v0.10.0", "0.9.9"), true);
  assert.equal(isNewerVersion("v0.1.0", "0.1.0"), false);
  assert.throws(() => isNewerVersion("latest", "0.1.0"));
});

test("checks a published release and returns a safe release link", async () => {
  const fetcher = (url) => {
    assert.equal(
      url,
      "https://api.github.com/repos/C1131-G/point-break/releases/latest"
    );
    return {
      ok: true,
      json: async () => ({
        tag_name: "v0.2.0",
        html_url: "https://github.com/C1131-G/point-break/releases/tag/v0.2.0",
        published_at: "2026-11-28T00:00:00Z",
      }),
    };
  };
  const result = await checkGitHubRelease({
    repository: "C1131-G/point-break",
    currentVersion: "0.1.0",
    fetcher,
  });
  assert.equal(result.updateAvailable, true);
  assert.equal(result.latestVersion, "v0.2.0");
});
