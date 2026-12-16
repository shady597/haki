/**
 * GlassCard — Apple-style glassmorphism container.
 *
 * On native:  expo-blur BlurView gives real backdrop blur.
 * On web:     CSS backdrop-filter via style prop (works in all modern browsers).
 *
 * Props mirror a subset of ViewProps plus style overrides.
 */
import React from "react";
import { Platform, Pressable, StyleSheet, View, ViewStyle } from "react-native";
import { BlurView } from "expo-blur";
import { useTheme } from "./ThemeContext";
import { colors } from "./theme";

type Props = {
  children: React.ReactNode;
  style?: ViewStyle | ViewStyle[];
  onPress?: () => void;
  intensity?: number;   // blur intensity 1-100 (native only)
};

export default function GlassCard({
  children,
  style,
  onPress,
  intensity = 55,
}: Props) {
  const { theme } = useTheme();
  const c = colors(theme);

  const baseStyle: ViewStyle = {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.glassBorder,
    overflow: "hidden",
    // Shadow
    shadowColor: c.glassShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 24,
    elevation: 6,
  };

  const webGlass: ViewStyle =
    Platform.OS === "web"
      ? ({
          backgroundColor: c.glassBg,
          // @ts-ignore web-only
          backdropFilter: "blur(20px) saturate(1.4)",
          WebkitBackdropFilter: "blur(20px) saturate(1.4)",
        } as ViewStyle)
      : {};

  if (Platform.OS !== "web") {
    // Native: use BlurView for real backdrop blur
    const inner = (
      <BlurView
        intensity={intensity}
        tint={theme === "dark" ? "dark" : "light"}
        style={[baseStyle, StyleSheet.flatten(style)]}
      >
        <View
          style={{
            position: "absolute",
            top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: c.glassBg,
            borderRadius: 18,
          }}
        />
        {children}
      </BlurView>
    );

    if (onPress) {
      return (
        <Pressable
          onPress={onPress}
          style={({ pressed }) => [{ opacity: pressed ? 0.88 : 1 }]}
        >
          {inner}
        </Pressable>
      );
    }
    return inner;
  }

  // Web path
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          baseStyle,
          webGlass,
          StyleSheet.flatten(style),
          { opacity: pressed ? 0.88 : 1, cursor: "pointer" } as ViewStyle,
        ]}
      >
        {children}
      </Pressable>
    );
  }

  return (
    <View style={[baseStyle, webGlass, StyleSheet.flatten(style)]}>
      {children}
    </View>
  );
}
