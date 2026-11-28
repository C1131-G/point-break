import { ArrowSquareOutIcon } from "@phosphor-icons/react/ArrowSquareOut";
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

const navLinkClass =
  "relative flex h-full items-center px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-transparent aria-[current=page]:after:bg-accent";

const AppContent = () => {
  const { release } = usePreferences();
  return (
    <div className="bg-background text-foreground flex min-h-screen flex-col">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="bg-card border-b">
        <div className="mx-auto flex h-16 max-w-[1440px] items-stretch gap-6 px-5 lg:px-8">
          <Link
            aria-label="SSAIT Archery Analysis, library"
            className="flex min-w-0 items-center gap-3"
            to="/"
          >
            <img
              alt=""
              className="size-10 shrink-0 border bg-white object-contain"
              height={500}
              src="/ssait-logo.png"
              width={500}
            />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[0.9375rem] font-semibold tracking-tight">
                SSAIT Archery Analysis
              </span>
              <span className="text-muted-foreground block truncate text-xs">
                Shot-cycle review
              </span>
            </span>
          </Link>
          <nav
            aria-label="Main navigation"
            className="ml-auto flex items-stretch"
          >
            <Link
              activeOptions={{ exact: true }}
              activeProps={{ "aria-current": "page" }}
              className={navLinkClass}
              to="/"
            >
              Library
            </Link>
            <Link
              activeProps={{ "aria-current": "page" }}
              className={navLinkClass}
              to="/settings"
            >
              Settings
            </Link>
          </nav>
        </div>
      </header>
      {release?.updateAvailable === true && (
        <aside
          aria-label="Update available"
          className="bg-accent text-accent-foreground"
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2 text-sm lg:px-8">
            <p className="font-medium">
              Version {release.latestVersion} is ready to download.
            </p>
            <a
              className="inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 hover:decoration-2"
              href={release.releaseUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              Open release on GitHub
              <ArrowSquareOutIcon aria-hidden="true" className="size-4" />
            </a>
          </div>
        </aside>
      )}
      <main
        className="mx-auto w-full max-w-[1440px] flex-1 px-5 py-8 lg:px-8 lg:py-10"
        id="main-content"
      >
        <Outlet />
      </main>
      <footer className="border-t">
        <div className="text-muted-foreground mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-5 gap-y-1 px-5 py-4 text-xs lg:px-8">
          <span>© Sanjeeva Singh Archery Institute Trust</span>
          <span>Phase model: Lee &amp; Hwang (2025)</span>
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

const NotFound = () => (
  <div className="mx-auto max-w-xl py-20">
    <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
    <p className="text-muted-foreground mt-2">
      This address does not match an analysis or page in the app.
    </p>
    <Link
      className="text-primary dark:text-foreground mt-6 inline-block font-semibold underline"
      to="/"
    >
      Back to the library
    </Link>
  </div>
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
  notFoundComponent: NotFound,
  shellComponent: RootDocument,
});
