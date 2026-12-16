/**
 * useFocusEffect — fires a callback when the component mounts and whenever
 * the app comes back to the foreground (AppState change).
 * Lightweight substitute for React Navigation's useFocusEffect since this
 * app uses a custom tab bar rather than React Navigation.
 */
import { useEffect } from "react";
import { AppState } from "react-native";

export function useFocusEffect(callback: () => void) {
  useEffect(() => {
    callback();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") callback();
    });
    return () => sub.remove();
  }, []);
}
