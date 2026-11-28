import {
  createRootRoute,
  HeadContent,
  Link,
  Outlet,
  Scripts,
} from "@tanstack/react-router";

import { PreferencesProvider, usePreferences } from "@/lib/preferences";

import appCss from "@workspace/ui/globals.css?url";

const RootDocument = ({ children }: { children: React.ReactNode }) => (
  <html lang="en" suppressHydrationWarning>
    <head>
      <HeadContent />
      <script src="/theme-init.js" />
    </head>
    <body>
      {children}
      <Scripts />
    </body>
  </html>
);

const AppContent = () => {
  const { release } = usePreferences();
  return (
    <div className="bg-background text-foreground min-h-screen">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="border-border bg-card border-b">
        <div className="mx-auto flex max-w-[1440px] items-center gap-4 px-5 py-4 lg:px-8">
          <Link
            aria-label="SSAIT Archery Analysis home"
            className="flex min-w-0 items-center gap-3"
            to="/"
          >
            <img
              alt=""
              className="size-11 rounded-full bg-white object-contain p-1"
              height={500}
              src="/ssait-logo.png"
              width={500}
            />
            <span className="min-w-0">
              <span className="block truncate font-semibold tracking-tight">
                SSAIT Archery Analysis
              </span>
              <span className="text-muted-foreground block text-xs">
                Shot cycle studio
              </span>
            </span>
          </Link>
          <nav
            aria-label="Main navigation"
            className="ml-auto flex items-center gap-3"
          >
            <Link
              activeProps={{ "aria-current": "page" }}
              className="hover:bg-muted focus-visible:outline-ring rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
              to="/settings"
            >
              Settings
            </Link>
          </nav>
          <span className="border-border text-muted-foreground hidden rounded-full border px-3 py-1 text-xs font-medium sm:inline-flex">
            Local analysis
          </span>
        </div>
      </header>
      <main
        className="mx-auto max-w-[1440px] px-5 py-7 lg:px-8 lg:py-9"
        id="main-content"
      >
        {release?.updateAvailable === true && (
          <aside
            aria-label="Update available"
            className="border-primary/30 bg-primary/10 mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3"
          >
            <p className="text-sm font-medium">
              Version {release.latestVersion} is available.
            </p>
            <a
              className="text-primary focus-visible:outline-ring rounded-md text-sm font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
              href={release.releaseUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              View GitHub release (opens in browser)
            </a>
          </aside>
        )}
        <Outlet />
      </main>
      <footer className="border-border bg-card border-t">
        <div className="text-muted-foreground mx-auto flex max-w-[1440px] flex-wrap items-center gap-2 px-5 py-5 text-xs lg:px-8">
          <span>© Sanjeeva Singh Archery Institute Trust</span>
          <span aria-hidden="true">·</span>
          <span>Phase model: Lee &amp; Hwang (2025)</span>
          <span aria-hidden="true">·</span>
          <span>
            Clock views: SSAIT Kinovea Shot-Cycle Parameter Guide v1.0
          </span>
        </div>
      </footer>
    </div>
  );
};

const AppShell = () => (
  <PreferencesProvider>
    <AppContent />
  </PreferencesProvider>
);

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "SSAIT Archery Analysis" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  component: AppShell,
  notFoundComponent: () => (
    <p className="py-20 text-center">This page is not in the demo.</p>
  ),
  shellComponent: RootDocument,
});
