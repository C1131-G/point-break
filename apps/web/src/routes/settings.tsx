import { ArrowSquareOutIcon } from "@phosphor-icons/react/ArrowSquareOut";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";

import { fieldClass, labelClass, PageHeading } from "@/components/plate";
import { usePreferences } from "@/lib/preferences";

const THEMES = [
  { value: "system", label: "System", hint: "Follows Windows" },
  { value: "light", label: "Light", hint: "Best in daylight" },
  { value: "dark", label: "Dark", hint: "Best in dim rooms" },
] as const;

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
  let versionLabel = "Desktop app only";
  if (version) {
    versionLabel = `Version ${version}`;
  } else if (desktop) {
    versionLabel = "Reading version…";
  }
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeading
        meta="Appearance and desktop release checks. Saved on this computer."
        title="Settings"
      />
      <Card aria-labelledby="appearance-heading">
        <CardHeader>
          <CardTitle id="appearance-heading">Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <fieldset>
            <legend className={labelClass}>Theme</legend>
            <div className="grid gap-px border bg-[var(--border)] sm:grid-cols-3">
              {THEMES.map((choice) => (
                <label
                  className="bg-card has-checked:bg-secondary hover:bg-muted focus-within:outline-ring has-checked:after:bg-accent relative flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3 text-sm transition-colors focus-within:outline-2 focus-within:-outline-offset-2 has-checked:after:absolute has-checked:after:inset-x-0 has-checked:after:bottom-0 has-checked:after:h-0.5"
                  key={choice.value}
                >
                  <input
                    checked={theme === choice.value}
                    className="size-4"
                    name="theme"
                    onChange={() => setTheme(choice.value)}
                    type="radio"
                    value={choice.value}
                  />
                  <span>
                    <span className="block font-semibold">{choice.label}</span>
                    <span className="text-muted-foreground block text-xs">
                      {choice.hint}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </CardContent>
      </Card>
      <Card aria-labelledby="updates-heading">
        <CardHeader>
          <CardTitle id="updates-heading" meta={versionLabel}>
            Desktop updates
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div>
            <label className={labelClass} htmlFor="release-repository">
              GitHub release repository
            </label>
            <input
              className={fieldClass}
              id="release-repository"
              onChange={(event) => setRepository(event.target.value)}
              placeholder="owner/repo"
              spellCheck={false}
              type="text"
              value={repository}
            />
            <p className="text-muted-foreground mt-1.5 text-xs">
              Use owner/repo or a GitHub repository URL. Updates need a
              published release tagged like v0.2.0.
            </p>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <input
              checked={notifications}
              className="size-4"
              onChange={(event) => setNotifications(event.target.checked)}
              type="checkbox"
            />
            Show a Windows notification when a new release is found
          </label>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-5">
            <Button
              disabled={
                !(desktop && repository.trim()) || status === "checking"
              }
              onClick={() => void checkNow()}
              type="button"
            >
              {status === "checking" ? "Checking…" : "Check for updates"}
            </Button>
            <div aria-live="polite" className="text-sm">
              {!desktop && (
                <p className="text-muted-foreground">
                  Release checks run in the desktop app.
                </p>
              )}
              {status === "error" && (
                <p className="text-destructive">{error}</p>
              )}
              {status === "success" && release && (
                <p className="font-medium">
                  {release.updateAvailable
                    ? `Version ${release.latestVersion} is available.`
                    : `Up to date. Latest release is ${release.latestVersion}.`}
                </p>
              )}
            </div>
            {release?.updateAvailable === true && (
              <a
                className="text-primary dark:text-foreground inline-flex items-center gap-1.5 text-sm font-semibold underline underline-offset-4 hover:decoration-2"
                href={release.releaseUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                Open release on GitHub
                <ArrowSquareOutIcon aria-hidden="true" className="size-4" />
              </a>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export const Route = createFileRoute("/settings")({
  component: Settings,
  head: () => ({ meta: [{ title: "Settings | SSAIT Archery Analysis" }] }),
});
