/**
 * InstallBanner
 *
 * Slides down from the top of the screen when `canInstall` is true.
 * Dismisses automatically after the user taps Install or the ✕ button.
 * Visible only on web and only once per session (dismiss() sets bannerDismissed).
 */
import { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useTheme } from "./ThemeContext";
import { colors } from "./theme";
import { usePWA } from "./PWAContext";

export default function InstallBanner() {
  const { canInstall, isInstalled, install, dismiss, bannerDismissed } = usePWA();
  const { theme } = useTheme();
  const c = colors(theme);

  const slideY = useRef(new Animated.Value(-120)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const visible = canInstall && !isInstalled && !bannerDismissed;

  useEffect(() => {
    if (Platform.OS !== "web") return;

    if (visible) {
      // Slight delay so the app shell renders first
      const t = setTimeout(() => {
        Animated.parallel([
          Animated.spring(slideY, {
            toValue: 0,
            tension: 65,
            friction: 10,
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 1,
            duration: 280,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]).start();
      }, 1200);
      return () => clearTimeout(t);
    } else {
      Animated.parallel([
        Animated.timing(slideY, {
          toValue: -120,
          duration: 260,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible]);

  if (Platform.OS !== "web") return null;

  const handleInstall = async () => {
    await install();
    dismiss();
  };

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          transform: [{ translateY: slideY }],
          opacity,
          backgroundColor: theme === "dark"
            ? "rgba(10, 20, 10, 0.92)"
            : "rgba(240, 248, 240, 0.96)",
          borderColor: c.glassBorder,
          // @ts-ignore web
          backdropFilter: "blur(20px) saturate(1.4)",
          // @ts-ignore web
          WebkitBackdropFilter: "blur(20px) saturate(1.4)",
          shadowColor: c.glassShadow,
        },
      ]}
    >
      {/* Logo + text */}
      <View style={styles.left}>
        <Image
          source={require("../assets/logo.jpeg")}
          style={styles.logoImg}
          resizeMode="contain"
        />
        <View style={styles.textBlock}>
          <Text style={[styles.title, { color: c.text }]}>Install Haki</Text>
          <Text style={[styles.sub, { color: c.textMuted }]}>
            Add to home screen for offline access
          </Text>
        </View>
      </View>

      {/* Actions */}
      <View style={styles.actions}>
        <Pressable
          onPress={handleInstall}
          style={({ pressed }) => [
            styles.installBtn,
            { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={styles.installBtnText}>Install</Text>
        </Pressable>

        <Pressable
          onPress={dismiss}
          style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.5 }]}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={[styles.closeText, { color: c.textFaint }]}>✕</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 0,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 16,
    elevation: 20,
  },
  left: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    gap: 12,
  },
  logoImg: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "#1a1a1a",
  },
  textBlock: {
    flex: 1,
  },
  title: {
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 1,
  },
  sub: {
    fontSize: 11,
    lineHeight: 15,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginLeft: 12,
  },
  installBtn: {
    paddingVertical: 7,
    paddingHorizontal: 16,
    borderRadius: 20,
  },
  installBtnText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "700",
  },
  closeBtn: {
    padding: 4,
  },
  closeText: {
    fontSize: 15,
  },
});
