import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { FeedItem, fetchFeed, prettyName } from "../api";
import { useTheme } from "../ThemeContext";
import { colors } from "../theme";
import GlassCard from "../GlassCard";

// Animated wrapper so each card fades + slides in
function AnimatedCard({
  children,
  index,
  onPress,
}: {
  children: React.ReactNode;
  index: number;
  onPress: () => void;
}) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 420,
      delay: Math.min(index * 60, 600),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, []);

  return (
    <Animated.View
      style={{
        opacity: anim,
        transform: [
          {
            translateY: anim.interpolate({
              inputRange: [0, 1],
              outputRange: [24, 0],
            }),
          },
        ],
      }}
    >
      <GlassCard onPress={onPress} style={styles.card}>
        {children}
      </GlassCard>
    </Animated.View>
  );
}

export default function Feed() {
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const { theme } = useTheme();
  const c = colors(theme);

  const load = () => {
    setError(null);
    setItems(null);
    fetchFeed(20)
      .then(setItems)
      .catch((e: any) => {
        setError(e.message);
        setItems([]);
      });
  };

  useEffect(load, []);

  if (items === null) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={c.accent} size="large" />
      </View>
    );
  }

  return (
    <FlatList
      style={styles.list}
      data={items}
      keyExtractor={(item, i) => `${item.source}_${item.chunk_index}_${i}`}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      ListHeaderComponent={
        <View style={{ marginBottom: 12 }}>
          <Text style={[styles.title, { color: c.text }]}>Kenya Government Feed</Text>
          <Text style={[styles.subtitle, { color: c.textMuted }]}>
            Live updates · Documents corpus
          </Text>
          {error && (
            <Text style={[styles.error, { color: c.error }]}>
              Could not reach the backend ({error}).
            </Text>
          )}
          <Pressable
            onPress={load}
            style={({ pressed }) => [
              styles.refreshBtn,
              { borderColor: c.glassBorder, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={[styles.refreshText, { color: c.accent }]}>↻  Refresh</Text>
          </Pressable>
        </View>
      }
      ListEmptyComponent={
        <Text style={[styles.subtitle, { color: c.textMuted }]}>
          Nothing yet — start the backend and trigger POST /scrape or run ingest.
        </Text>
      }
      renderItem={({ item, index }) => {
        const isExpanded = expanded === index;
        return (
          <AnimatedCard
            index={index}
            onPress={() => setExpanded(isExpanded ? null : index)}
          >
            {/* Source row */}
            <View style={styles.cardHeader}>
              <Text style={[styles.source, { color: c.textFaint }]}>
                {item.is_scraped ? item.source : prettyName(item.source)}
              </Text>
              {item.is_scraped && (
                <View
                  style={[
                    styles.liveBadge,
                    { borderColor: c.accent, backgroundColor: c.accentSoft },
                  ]}
                >
                  <Text style={[styles.liveText, { color: c.accent }]}>LIVE</Text>
                </View>
              )}
            </View>

            {/* Headline */}
            {item.fact ? (
              <Text style={[styles.fact, { color: c.text }]}>{item.fact}</Text>
            ) : null}

            {/* Passage */}
            {isExpanded || !item.fact ? (
              <Text style={[styles.text, { color: c.textMuted }]}>{item.text}</Text>
            ) : (
              <Text style={[styles.more, { color: c.accent }]}>Read passage →</Text>
            )}

            {/* External link */}
            {isExpanded && item.is_scraped && item.url ? (
              <Text
                style={[styles.link, { color: c.accent }]}
                onPress={(e) => {
                  e.stopPropagation?.();
                  Linking.openURL(item.url!);
                }}
              >
                View on {new URL(item.url).hostname} ↗
              </Text>
            ) : null}
          </AnimatedCard>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  list:        { backgroundColor: "transparent" },
  center:      { flex: 1, alignItems: "center", justifyContent: "center" },
  title:       { fontSize: 20, fontWeight: "700", marginBottom: 2 },
  subtitle:    { fontSize: 12, marginBottom: 8 },
  error:       { fontSize: 12, marginTop: 6 },
  refreshBtn: {
    marginTop: 6,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: "flex-start",
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  refreshText: { fontSize: 13 },
  card:        { marginBottom: 12, padding: 16 },
  cardHeader:  { flexDirection: "row", alignItems: "center", marginBottom: 6, gap: 8 },
  source:      { fontSize: 11, flex: 1 },
  liveBadge:   { borderWidth: 1, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2 },
  liveText:    { fontSize: 9, fontWeight: "700", letterSpacing: 0.6 },
  fact:        { fontSize: 15, fontWeight: "600", marginBottom: 8, lineHeight: 22 },
  text:        { fontSize: 14, lineHeight: 21 },
  more:        { fontSize: 13 },
  link:        { fontSize: 12, marginTop: 10, textDecorationLine: "underline" },
});
