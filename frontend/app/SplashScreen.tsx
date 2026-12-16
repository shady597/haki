/**
 * SplashScreen
 *
 * Shown for ~1.4 s on first load.  The logo pulses gently, then the whole
 * screen fades out as the app shell fades in.
 *
 * Usage: render it conditionally in App while `ready === false`.
 */
import { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  Image,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "./ThemeContext";
import { colors } from "./theme";

type Props = {
  onDone: () => void;
};

export default function SplashScreen({ onDone }: Props) {
  const { theme } = useTheme();
  const c = colors(theme);

  const scale   = useRef(new Animated.Value(0.82)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const fade    = useRef(new Animated.Value(1)).current;   // whole screen fade-out

  useEffect(() => {
    // 1. Fade + scale the logo in
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 480,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        tension: 55,
        friction: 8,
        useNativeDriver: true,
      }),
    ]).start(() => {
      // 2. Gentle pulse
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.04, duration: 350, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1,    duration: 350, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]).start(() => {
        // 3. Fade the whole splash out
        Animated.timing(fade, {
          toValue: 0,
          duration: 400,
          delay: 200,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }).start(() => onDone());
      });
    });
  }, []);

  return (
    <Animated.View style={[styles.root, { opacity: fade }]} pointerEvents="none">
      <LinearGradient
        colors={theme === "dark"
          ? ["#060d06", "#0d1a0d", "#100808"]
          : ["#e8ede8", "#f0f4f0", "#f5eded"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <Animated.View style={{ opacity, transform: [{ scale }], alignItems: "center" }}>
        {/* Circular logo with a soft green glow ring */}
        <View style={styles.logoWrap}>
          <View style={[styles.glowRing, { borderColor: "rgba(0,102,0,0.35)" }]} />
          <Image
            source={require("../assets/logo.jpeg")}
            style={styles.logo}
            resizeMode="contain"
          />
        </View>

        <Text style={[styles.name, { color: c.text }]}>Haki</Text>
        <Text style={[styles.tagline, { color: c.textMuted }]}>
          Kenya Public Documents
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 1000,
    alignItems: "center",
    justifyContent: "center",
  },
  logoWrap: {
    width: 120,
    height: 120,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 24,
  },
  glowRing: {
    position: "absolute",
    width: 136,
    height: 136,
    borderRadius: 68,
    borderWidth: 2,
  },
  logo: {
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: "#1a1a1a",
  },
  name: {
    fontSize: 36,
    fontWeight: "800",
    letterSpacing: -1,
  },
  tagline: {
    fontSize: 13,
    marginTop: 4,
    letterSpacing: 0.3,
  },
});
