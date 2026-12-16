/**
 * InstallButton — compact chip shown in the app header when install is available.
 * Hidden when already installed or install prompt isn't available.
 */
import { Platform, Pressable, StyleSheet, Text } from "react-native";
import { useTheme } from "./ThemeContext";
import { colors } from "./theme";
import { usePWA } from "./PWAContext";

export default function InstallButton() {
  const { canInstall, isInstalled, install } = usePWA();
  const { theme } = useTheme();
  const c = colors(theme);

  if (Platform.OS !== "web" || !canInstall || isInstalled) return null;

  return (
    <Pressable
      onPress={install}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: c.accent,
          backgroundColor: c.accentSoft,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <Text style={[styles.label, { color: c.accent }]}>⬇ Install app</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 5,
    paddingHorizontal: 12,
    alignSelf: "flex-start",
    marginTop: 6,
  },
  label: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
});
