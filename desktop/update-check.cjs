"use strict";

const VERSION_PATTERN =
  /^v?(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)(?:\+[-\w.]+)?$/u;
const REPOSITORY_PATTERN = /^[a-z\d](?:[a-z\d-]{0,38})\/[a-z\d_.-]+$/iu;
const GITHUB_PREFIX = /^https:\/\/github\.com\//iu;
const GIT_SUFFIX = /\.git$/iu;
const TRAILING_SLASH = /\/+$/u;

const normalizeRepository = (input) => {
  if (typeof input !== "string") {
    throw new TypeError("Enter a GitHub repository as owner/repo.");
  }
  let value = input.trim();
  value = value.replace(GITHUB_PREFIX, "");
  value = value.replace(GIT_SUFFIX, "").replace(TRAILING_SLASH, "");
  if (!REPOSITORY_PATTERN.test(value) || value.includes("..")) {
    throw new Error("Enter a public GitHub repository as owner/repo.");
  }
  return value;
};

const parseVersion = (tag) => {
  const match = VERSION_PATTERN.exec(tag);
  if (!match) {
    throw new Error("The GitHub release tag must use vMAJOR.MINOR.PATCH.");
  }
  return [
    Number(match.groups.major),
    Number(match.groups.minor),
    Number(match.groups.patch),
  ];
};

const isNewerVersion = (latest, current) => {
  const latestParts = parseVersion(latest);
  const currentParts = parseVersion(current);
  for (let index = 0; index < 3; index += 1) {
    if (latestParts[index] !== currentParts[index]) {
      return latestParts[index] > currentParts[index];
    }
  }
  return false;
};

const checkGitHubRelease = async ({
  repository,
  currentVersion,
  fetcher = fetch,
}) => {
  const repo = normalizeRepository(repository);
  const url = `https://api.github.com/repos/${repo}/releases/latest`;
  let response;
  try {
    response = await fetcher(url, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "SSAIT-Archery-Analysis",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new Error(
      "Could not reach GitHub. Check your connection and try again.",
      { cause: error }
    );
  }
  if (response.status === 404) {
    throw new Error("No published release was found for this repository.");
  }
  if (response.status === 403 || response.status === 429) {
    throw new Error("GitHub has limited update checks. Try again later.");
  }
  if (!response.ok) {
    throw new Error(`GitHub returned HTTP ${response.status}.`);
  }
  const release = await response.json();
  if (
    typeof release.tag_name !== "string" ||
    typeof release.html_url !== "string" ||
    !release.html_url
      .toLowerCase()
      .startsWith(`https://github.com/${repo.toLowerCase()}/releases/tag/`)
  ) {
    throw new Error("GitHub returned an unexpected release response.");
  }
  return {
    repository: repo,
    currentVersion,
    latestVersion: release.tag_name,
    releaseUrl: release.html_url,
    publishedAt:
      typeof release.published_at === "string" ? release.published_at : null,
    updateAvailable: isNewerVersion(release.tag_name, currentVersion),
  };
};

module.exports = { checkGitHubRelease, isNewerVersion, normalizeRepository };
