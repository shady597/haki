/**
 * PWAContext
 *
 * Captures the browser's `beforeinstallprompt` event and exposes:
 *   - `canInstall`  — true when the browser is ready to show its install prompt
 *   - `install()`   — calls prompt() and resolves to "accepted" | "dismissed"
 *   - `isInstalled` — true once the app is running in standalone mode
 *
 * Works only on web; on native the context is a no-op so screens don't crash.
 */
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Platform } from "react-native";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PWAContextValue {
  canInstall: boolean;
  isInstalled: boolean;
  install: () => Promise<"accepted" | "dismissed" | "unavailable">;
  dismiss: () => void;        // hide the banner without installing
  bannerDismissed: boolean;
}

const PWAContext = createContext<PWAContextValue>({
  canInstall: false,
  isInstalled: false,
  install: async () => "unavailable",
  dismiss: () => {},
  bannerDismissed: false,
});

export function PWAProvider({ children }: { children: React.ReactNode }) {
  const promptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [canInstall, setCanInstall]           = useState(false);
  const [isInstalled, setIsInstalled]         = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "web") return;

    // Already running as standalone PWA?
    const mq = window.matchMedia?.("(display-mode: standalone)");
    if (mq?.matches || (navigator as any).standalone) {
      setIsInstalled(true);
      return;
    }

    const handler = (e: Event) => {
      e.preventDefault();
      promptRef.current = e as BeforeInstallPromptEvent;
      setCanInstall(true);
    };

    window.addEventListener("beforeinstallprompt", handler as EventListener);

    // Track when user installs from outside the app
    window.addEventListener("appinstalled", () => {
      setIsInstalled(true);
      setCanInstall(false);
      promptRef.current = null;
    });

    return () => {
      window.removeEventListener("beforeinstallprompt", handler as EventListener);
    };
  }, []);

  const install = async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!promptRef.current) return "unavailable";
    await promptRef.current.prompt();
    const { outcome } = await promptRef.current.userChoice;
    promptRef.current = null;
    setCanInstall(false);
    return outcome;
  };

  const dismiss = () => setBannerDismissed(true);

  return (
    <PWAContext.Provider
      value={{ canInstall, isInstalled, install, dismiss, bannerDismissed }}
    >
      {children}
    </PWAContext.Provider>
  );
}

export function usePWA() {
  return useContext(PWAContext);
}
