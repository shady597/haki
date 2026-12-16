import { useCallback, useState } from "react";
import {
  FlatList,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect } from "../useFocusEffect";
import { Bookmark, getBookmarks, removeBookmark } from "../storage";
import { useTheme } from "../ThemeContext";
import { colors } from "../theme";
import GlassCard from "../GlassCard";

export default function Saved() {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [expanded, setExpanded]   = useState<string | null>(null);
  const { theme } = useTheme();
  const c = colors(theme);

  // Reload when tab is focused
  useFocusEffect(() => {
    setBookmarks(getBookmarks());
  });

  const remove = (id: string) => {
    removeBookmark(id);
    setBookmarks(getBookmarks());
  };

  if (bookmarks.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyIcon}>🔖</Text>
        <Text style={[styles.emptyTitle, { color: c.text }]}>No saved items yet</Text>
        <Text style={[styles.emptyText, { color: c.textMuted }]}>
          Tap the bookmark icon on any feed card to save it here for offline reading.
        </Text>
      </View>
    );
  }

  return (
    <FlatList
      style={styles.list}
      data={bookmarks}
      keyExtractor={(b) => b.id}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      ListHeaderComponent={
        <View style={{ marginBottom: 12 }}>
          <Text style={[styles.title, { color: c.text }]}>Saved items</Text>
          <Text style={[styles.sub, { color: c.textMuted }]}>
            {bookmarks.length} item{bookmarks.length !== 1 ? "s" : ""} · Tap to expand
          </Text>
        </View>
      }
      renderItem={({ item: b }) => {
        const isExpanded = expanded === b.id;
        return (
          <GlassCard
            onPress={() => setExpanded(isExpanded ? null : b.id)}
            style={styles.card}
          >
            <View style={styles.cardHeader}>
              <Text style={[styles.source, { color: c.textFaint }]}>{b.source}</Text>
              <Pressable
                onPress={(e) => { e.stopPropagation?.(); remove(b.id); }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={[styles.removeBtn, { color: c.error }]}>✕</Text>
              </Pressable>
            </View>

            {b.fact ? (
              <Text style={[styles.fact, { color: c.text }]}>{b.fact}</Text>
            ) : null}

            {isExpanded ? (
              <Text style={[styles.text, { color: c.textMuted }]}>{b.text}</Text>
            ) : (
              <Text style={[styles.more, { color: c.accent }]}>Read passage →</Text>
            )}

            {isExpanded && b.url ? (
              <Text
                style={[styles.link, { color: c.accent }]}
                onPress={() => Linking.openURL(b.url!)}
              >
                View source ↗
              </Text>
            ) : null}

            <Text style={[styles.savedAt, { color: c.textFaint }]}>
              Saved {new Date(b.savedAt).toLocaleDateString("en-KE", {
                day: "numeric", month: "short", year: "numeric",
              })}
            </Text>
          </GlassCard>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  list:        { backgroundColor: "transparent" },
  empty:       { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  emptyIcon:   { fontSize: 48, marginBottom: 16 },
  emptyTitle:  { fontSize: 18, fontWeight: "700", marginBottom: 8 },
  emptyText:   { fontSize: 13, textAlign: "center", lineHeight: 20 },
  title:       { fontSize: 20, fontWeight: "700", marginBottom: 2 },
  sub:         { fontSize: 12 },
  card:        { marginBottom: 12, padding: 16 },
  cardHeader:  { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  source:      { fontSize: 11, flex: 1 },
  removeBtn:   { fontSize: 13 },
  fact:        { fontSize: 15, fontWeight: "600", marginBottom: 8, lineHeight: 22 },
  text:        { fontSize: 14, lineHeight: 21 },
  more:        { fontSize: 13 },
  link:        { fontSize: 12, marginTop: 10, textDecorationLine: "underline" },
  savedAt:     { fontSize: 10, marginTop: 10 },
});
