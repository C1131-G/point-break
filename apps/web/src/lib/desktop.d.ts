export interface ReleaseCheck {
  currentVersion: string;
  latestVersion: string;
  publishedAt: string | null;
  releaseUrl: string;
  repository: string;
  updateAvailable: boolean;
}

declare global {
  interface Window {
    archeryDesktop?: {
      getVersion: () => Promise<string>;
      checkForUpdates: (
        repository: string,
        notify: boolean
      ) => Promise<ReleaseCheck>;
    };
  }
}
