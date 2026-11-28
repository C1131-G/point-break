import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card";

import { usePreferences } from "@/lib/preferences";

const Settings = () => {
  const {
    theme,
    setTheme,
    notifications,
    setNotifications,
    repository,
    setRepository,
    desktop,
    version,
    status,
    error,
    release,
    checkNow,
  } = usePreferences();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <p className="text-primary mb-2 text-sm font-semibold">PREFERENCES</p>
        <h1 className="font-serif text-4xl tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-3">
          Choose how the app looks and how it checks GitHub for new desktop
          releases.
        </p>
      </div>
      <Card>
        <CardHeader>
          <h2 className="font-serif text-2xl">Appearance</h2>
        </CardHeader>
        <CardContent>
          <fieldset>
            <legend className="mb-3 text-sm font-medium">Theme</legend>
            <div className="flex flex-wrap gap-3">
              {(["system", "light", "dark"] as const).map((choice) => (
                <label
                  className="border-border has-checked:border-primary has-checked:bg-primary/10 focus-within:outline-ring flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm focus-within:outline-2 focus-within:outline-offset-2"
                  key={choice}
                >
                  <input
                    checked={theme === choice}
                    name="theme"
                    onChange={() => setTheme(choice)}
                    type="radio"
                    value={choice}
                  />
                  <span className="capitalize">{choice}</span>
                </label>
              ))}
            </div>
            <p className="text-muted-foreground mt-3 text-sm">
              System follows your device appearance.
            </p>
          </fieldset>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <h2 className="font-serif text-2xl">Desktop updates</h2>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="text-muted-foreground text-sm">
            Current version:{" "}
            {version ?? (desktop ? "Loading…" : "Desktop app only")}
          </p>
          <div className="space-y-2">
            <label
              className="block text-sm font-medium"
              htmlFor="release-repository"
            >
              GitHub release repository
            </label>
            <input
              className="border-input bg-background text-foreground focus-visible:outline-ring w-full rounded-lg border px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
              id="release-repository"
              onChange={(event) => setRepository(event.target.value)}
              spellCheck={false}
              type="text"
              value={repository}
            />
            <p className="text-muted-foreground text-sm">
              Use owner/repo or a GitHub repository URL. Updates require a
              published release tagged like v0.2.0.
            </p>
          </div>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              checked={notifications}
              onChange={(event) => setNotifications(event.target.checked)}
              type="checkbox"
            />
            Show a desktop notification when a new release is found
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={
                !(desktop && repository.trim()) || status === "checking"
              }
              onClick={() => void checkNow()}
              type="button"
            >
              {status === "checking" ? "Checking…" : "Check for updates"}
            </Button>
            {!desktop && (
              <p className="text-muted-foreground text-sm">
                Open the desktop app to check releases.
              </p>
            )}
          </div>
          <div aria-live="polite" className="text-sm">
            {status === "error" && <p className="text-destructive">{error}</p>}
            {status === "success" && release && (
              <p>
                {release.updateAvailable
                  ? `Version ${release.latestVersion} is available.`
                  : `You're up to date. Latest release: ${release.latestVersion}.`}
              </p>
            )}
          </div>
          {release?.updateAvailable === true && (
            <a
              className="text-primary focus-visible:outline-ring inline-block text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
              href={release.releaseUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              View release on GitHub (opens in browser)
            </a>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export const Route = createFileRoute("/settings")({
  component: Settings,
  head: () => ({ meta: [{ title: "Settings | SSAIT Archery Analysis" }] }),
});
