import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import type { ReleaseCheck } from "./desktop";

type Theme = "system" | "light" | "dark";
type CheckStatus = "idle" | "checking" | "success" | "error";

interface PreferencesContextValue {
  checkNow: (repository?: string) => Promise<void>;
  desktop: boolean;
  error: string | null;
  notifications: boolean;
  release: ReleaseCheck | null;
  repository: string;
  setNotifications: (enabled: boolean) => void;
  setRepository: (repository: string) => void;
  setTheme: (theme: Theme) => void;
  status: CheckStatus;
  theme: Theme;
  version: string | null;
}

const REPOSITORY = "C1131-G/point-break";
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const PreferencesContext = createContext<PreferencesContextValue | null>(null);

const readTheme = (): Theme => {
  try {
    const value = localStorage.getItem("archery-theme");
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
};

const readText = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};

const applyTheme = (theme: Theme) => {
  const dark =
    theme === "dark" ||
    (theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
};

export const PreferencesProvider = ({ children }: { children: ReactNode }) => {
  const [theme, setTheme] = useState<Theme>("system");
  const [notifications, setNotifications] = useState(true);
  const [repository, setRepository] = useState(REPOSITORY);
  const [desktop, setDesktop] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const [status, setStatus] = useState<CheckStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [release, setRelease] = useState<ReleaseCheck | null>(null);
  const updatePreferences = useRef({
    repository: REPOSITORY,
    notifications: true,
  });
  const lastCheckAt = useRef(0);
  const checkId = useRef(0);

  const runCheck = useCallback(
    async (repo: string, notify: boolean, showProgress: boolean) => {
      if (!window.archeryDesktop) {
        return;
      }
      checkId.current += 1;
      const currentCheck = checkId.current;
      lastCheckAt.current = Date.now();
      if (showProgress) {
        setStatus("checking");
      }
      setError(null);
      try {
        const result = await window.archeryDesktop.checkForUpdates(
          repo,
          notify
        );
        if (currentCheck === checkId.current) {
          setRelease(result);
          setStatus("success");
        }
      } catch (error_) {
        if (currentCheck === checkId.current) {
          setRelease(null);
          setError(
            error_ instanceof Error
              ? error_.message
              : "Could not check for updates."
          );
          setStatus("error");
        }
      }
    },
    []
  );
  const checkNow = async (repo = repository) =>
    runCheck(repo, notifications, true);

  useEffect(() => {
    const savedTheme = readTheme();
    setTheme(savedTheme);
    applyTheme(savedTheme);
    const savedNotifications =
      readText("archery-update-notifications", "true") === "true";
    setNotifications(savedNotifications);
    const savedRepository = readText("archery-release-repository", REPOSITORY);
    setRepository(savedRepository);
    updatePreferences.current = {
      repository: savedRepository,
      notifications: savedNotifications,
    };
    if (window.archeryDesktop) {
      setDesktop(true);
      void window.archeryDesktop.getVersion().then(setVersion);
      const automaticCheck = () => {
        const {
          repository: currentRepository,
          notifications: currentNotifications,
        } = updatePreferences.current;
        if (currentRepository.trim()) {
          void runCheck(currentRepository, currentNotifications, false);
        }
      };
      automaticCheck();
      const timer = window.setInterval(
        automaticCheck,
        UPDATE_CHECK_INTERVAL_MS
      );
      const checkOnFocus = () => {
        if (Date.now() - lastCheckAt.current >= UPDATE_CHECK_INTERVAL_MS) {
          automaticCheck();
        }
      };
      window.addEventListener("focus", checkOnFocus);
      return () => {
        window.clearInterval(timer);
        window.removeEventListener("focus", checkOnFocus);
        checkId.current += 1;
      };
    }
  }, [runCheck]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      if (theme === "system") {
        applyTheme(theme);
      }
    };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme]);

  const updateNotifications = (enabled: boolean) => {
    setNotifications(enabled);
    updatePreferences.current.notifications = enabled;
    try {
      localStorage.setItem("archery-update-notifications", String(enabled));
    } catch {
      /* Ignore restricted storage. */
    }
  };
  const updateTheme = (value: Theme) => {
    setTheme(value);
    applyTheme(value);
    try {
      localStorage.setItem("archery-theme", value);
    } catch {
      /* Ignore restricted storage. */
    }
  };
  const updateRepository = (value: string) => {
    setRepository(value);
    updatePreferences.current.repository = value;
    checkId.current += 1;
    setRelease(null);
    setStatus("idle");
    try {
      localStorage.setItem("archery-release-repository", value);
    } catch {
      /* Ignore restricted storage. */
    }
  };

  return (
    <PreferencesContext.Provider
      value={{
        theme,
        setTheme: updateTheme,
        notifications,
        setNotifications: updateNotifications,
        repository,
        setRepository: updateRepository,
        desktop,
        version,
        status,
        error,
        release,
        checkNow,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
};

export const usePreferences = () => {
  const value = useContext(PreferencesContext);
  if (!value) {
    throw new Error("PreferencesProvider is missing.");
  }
  return value;
};
