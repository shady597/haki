import { useEffect, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { BlurView } from "expo-blur";
import { ThemeProvider, useTheme } from "./app/ThemeContext";
import { colors } from "./app/theme";
import { PWAProvider } from "./app/PWAContext";
import KenyaBackground from "./app/KenyaBackground";
import GlassCard from "./app/GlassCard";
import InstallBanner from "./app/InstallBanner";
import InstallButton from "./app/InstallButton";
import SplashScreen from "./app/SplashScreen";
import DocReader from "./app/screens/DocReader";
import Docs from "./app/screens/Docs";
import Feed from "./app/screens/Feed";
import Home from "./app/screens/Home";
import { registerServiceWorker } from "./app/registerSW";

type Tab = "feed" | "ask" | "docs";

const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: "feed",  label: "Feed",      icon: "📡" },
  { key: "ask",   label: "Ask",       icon: "💬" },
  { key: "docs",  label: "Documents", icon: "📄" },
];

function TabBar({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const { theme, toggle } = useTheme();
  const c = colors(theme);

  const barContent = (
    <View style={styles.tabRow}>
      {TABS.map((t) => {
        const active = tab === t.key;
        return (
          <Pressable
            key={t.key}
            onPress={() => setTab(t.key)}
            style={({ pressed }) => [
              styles.tabItem,
              active && { backgroundColor: c.accentSoft, borderRadius: 12 },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Text style={styles.tabIcon}>{t.icon}</Text>
            <Text
              style={[
                styles.tabLabel,
                {
                  color: active ? c.accent : c.textFaint,
                  fontWeight: active ? "700" : "400",
                },
              ]}
            >
              {t.label}
            </Text>
          </Pressable>
        );
      })}

      <Pressable
        onPress={toggle}
        style={({ pressed }) => [styles.toggleBtn, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.tabIcon}>{theme === "dark" ? "☀️" : "🌙"}</Text>
      </Pressable>
    </View>
  );

  if (Platform.OS !== "web") {
    return (
      <BlurView
        intensity={70}
        tint={theme === "dark" ? "dark" : "light"}
        style={[styles.tabBar, { borderTopColor: c.tabGlassBorder, backgroundColor: c.tabGlassBg }]}
      >
        {barContent}
      </BlurView>
    );
  }

  return (
    <View
      style={[
        styles.tabBar,
        {
          borderTopColor: c.tabGlassBorder,
          backgroundColor: c.tabGlassBg,
          // @ts-ignore web-only properties
          backdropFilter: "blur(24px) saturate(1.5)",
          // @ts-ignore web-only properties
          WebkitBackdropFilter: "blur(24px) saturate(1.5)",
        },
      ]}
    >
      {barContent}
    </View>
  );
}

function AppShell() {
  const [tab, setTab]               = useState<Tab>("feed");
  const [openSource, setOpenSource] = useState<string | null>(null);
  const [splashDone, setSplashDone] = useState(false);
  const { theme } = useTheme();
  const c = colors(theme);

  // Register service worker once on web
  useEffect(() => {
    if (Platform.OS === "web") registerServiceWorker();
  }, []);

  return (
    <KenyaBackground>
      {/* Splash — renders on top until animation completes */}
      {!splashDone && <SplashScreen onDone={() => setSplashDone(true)} />}

      {/* Install banner sits above everything, slides in from top */}
      <InstallBanner />

      <View style={[styles.shell, { paddingTop: 44 }]}>
        {openSource ? (
          <DocReader source={openSource} onBack={() => setOpenSource(null)} />
        ) : (
          <>
            {/* Page header */}
            <GlassCard style={styles.header}>
              <View style={styles.headerRow}>
                <Image
                  source={require("./assets/logo.jpeg")}
                  style={styles.logoImg}
                  resizeMode="contain"
                />
                <View style={styles.headerText}>
                  <Text style={[styles.appTitle, { color: c.text }]}>Haki</Text>
                  <Text style={[styles.appSub, { color: c.textMuted }]}>
                    Kenya Public Documents
                  </Text>
                </View>
              </View>
              {/* Install chip — only visible on web when prompt is available */}
              <InstallButton />
            </GlassCard>

            <View style={styles.content}>
              {tab === "feed" && <Feed />}
              {tab === "ask" && <Home />}
              {tab === "docs" && <Docs onOpen={setOpenSource} />}
            </View>

            <TabBar tab={tab} setTab={setTab} />
          </>
        )}
      </View>
    </KenyaBackground>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <PWAProvider>
        <AppShell />
      </PWAProvider>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1 },
  header: {
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  logoImg: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#1a1a1a",
  },
  headerText: {
    flex: 1,
  },
  appTitle: {
    fontSize: 26,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  appSub: {
    fontSize: 12,
    marginTop: 1,
    letterSpacing: 0.2,
  },
  content:   { flex: 1 },
  tabBar:    { borderTopWidth: StyleSheet.hairlineWidth },
  tabRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    paddingBottom: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 4,
    gap: 3,
  },
  tabIcon:  { fontSize: 20 },
  tabLabel: { fontSize: 10, letterSpacing: 0.1 },
  toggleBtn: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: "center",
  },
});
