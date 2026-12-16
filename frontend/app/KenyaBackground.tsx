/**
 * KenyaBackground
 *
 * Renders a full-screen animated canvas of slowly drifting, blurred blobs in
 * Kenya flag colours (black, red, green) on a gradient base.  The blobs use
 * React Native's Animated API so they work on both native and web without any
 * extra dependencies.
 *
 * Usage: wrap your screen content with <KenyaBackground> … </KenyaBackground>
 */
import { useEffect, useRef } from "react";
import { Animated, Dimensions, Easing, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "./ThemeContext";
import { KENYA } from "./theme";

const { width: W, height: H } = Dimensions.get("window");

// Each blob: initial position, size, color, animation durations & phases
const BLOBS = [
  // Kenya red — large, top-left drift
  { x: W * 0.05, y: H * 0.08,  r: W * 0.70, color: KENYA.redSoft,   dur: 14000, phase: 0    },
  // Kenya green — large, bottom-right drift
  { x: W * 0.40, y: H * 0.55,  r: W * 0.75, color: KENYA.greenSoft, dur: 17000, phase: 3000 },
  // dark/black — mid, slow drift
  { x: W * 0.20, y: H * 0.35,  r: W * 0.55, color: KENYA.blackSoft, dur: 22000, phase: 6000 },
  // second red accent — small, fast
  { x: W * 0.65, y: H * 0.15,  r: W * 0.40, color: KENYA.redSoft,   dur: 11000, phase: 1500 },
  // second green accent — bottom-left
  { x: W * 0.0,  y: H * 0.70,  r: W * 0.50, color: KENYA.greenSoft, dur: 19000, phase: 8000 },
  // extra dark — top-right
  { x: W * 0.55, y: H * 0.0,   r: W * 0.45, color: KENYA.blackSoft, dur: 16000, phase: 4500 },
];

// Travel distance: each blob wanders ±WANDER pixels from its start
const WANDER_X = W * 0.18;
const WANDER_Y = H * 0.12;

function Blob({
  x, y, r, color, dur, phase,
}: {
  x: number; y: number; r: number; color: string; dur: number; phase: number;
}) {
  const aX = useRef(new Animated.Value(0)).current;
  const aY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // Stagger start by phase ms so blobs don't all move in sync
    const delay = setTimeout(() => {
      const loopX = Animated.loop(
        Animated.sequence([
          Animated.timing(aX, {
            toValue: 1,
            duration: dur,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(aX, {
            toValue: 0,
            duration: dur,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      );
      const loopY = Animated.loop(
        Animated.sequence([
          Animated.timing(aY, {
            toValue: 1,
            duration: dur * 1.3,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(aY, {
            toValue: 0,
            duration: dur * 1.3,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      );
      loopX.start();
      loopY.start();
    }, phase);

    return () => {
      clearTimeout(delay);
      aX.stopAnimation();
      aY.stopAnimation();
    };
  }, []);

  const translateX = aX.interpolate({
    inputRange: [0, 1],
    outputRange: [-WANDER_X, WANDER_X],
  });
  const translateY = aY.interpolate({
    inputRange: [0, 1],
    outputRange: [-WANDER_Y, WANDER_Y],
  });

  return (
    <Animated.View
      style={{
        position: "absolute",
        left: x - r / 2,
        top: y - r / 2,
        width: r,
        height: r,
        borderRadius: r / 2,
        backgroundColor: color,
        // Web gets CSS blur; native falls back gracefully (blobs still look fine)
        // @ts-ignore — web-only style property
        filter: "blur(72px)",
        transform: [{ translateX }, { translateY }],
      }}
    />
  );
}

type Props = { children: React.ReactNode };

export default function KenyaBackground({ children }: Props) {
  const { theme } = useTheme();

  const gradStart = theme === "dark" ? "#060d06" : "#ecf0ec";
  const gradEnd   = theme === "dark" ? "#100808" : "#f5eded";

  return (
    <View style={StyleSheet.absoluteFill}>
      {/* Base gradient */}
      <LinearGradient
        colors={[gradStart, gradEnd]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Animated blobs */}
      {BLOBS.map((b, i) => (
        <Blob key={i} {...b} />
      ))}

      {/* Subtle horizontal stripe suggestion of the flag bands — very low opacity */}
      <View style={[styles.stripe, { top: H * 0.30, backgroundColor: theme === "dark" ? "rgba(190,0,39,0.04)" : "rgba(190,0,39,0.03)" }]} />
      <View style={[styles.stripe, { top: H * 0.47, height: H * 0.06, backgroundColor: theme === "dark" ? "rgba(26,26,26,0.06)" : "rgba(26,26,26,0.04)" }]} />
      <View style={[styles.stripe, { top: H * 0.60, backgroundColor: theme === "dark" ? "rgba(0,102,0,0.04)" : "rgba(0,102,0,0.03)" }]} />

      {/* Content sits on top */}
      <View style={StyleSheet.absoluteFill}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  stripe: {
    position: "absolute",
    left: 0,
    right: 0,
    height: H * 0.08,
  },
});
