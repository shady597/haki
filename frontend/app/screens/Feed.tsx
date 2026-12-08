import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { FeedItem, fetchFeed, prettyName } from "../api";

export default function Feed() {
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);

  const load = () => {
    setError(null);
    fetchFeed(15)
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
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <FlatList
      data={items}
      keyExtractor={(item, i) => `${item.source}_${item.chunk_index}_${i}`}
      contentContainerStyle={{ padding: 16 }}
      ListHeaderComponent={
        <View style={{ marginBottom: 12 }}>
          <Text style={styles.title}>From Kenya's public documents</Text>
          <Text style={styles.subtitle}>
            Today's passages. Tap one to read the full excerpt.
          </Text>
          {error && (
            <Text style={styles.error}>
              Could not reach the backend ({error}). Is it running and ingested?
            </Text>
          )}
        </View>
      }
      ListEmptyComponent={
        <Text style={styles.subtitle}>
          Nothing ingested yet. Run POST /ingest on the backend.
        </Text>
      }
      renderItem={({ item, index }) => (
        <Pressable
          onPress={() => setExpanded(expanded === index ? null : index)}
          style={styles.card}
        >
          {item.fact ? <Text style={styles.fact}>{item.fact}</Text> : null}
          <Text style={styles.source}>{prettyName(item.source)}</Text>
          {expanded === index || !item.fact ? (
            <Text style={styles.text}>{item.text}</Text>
          ) : (
            <Text style={styles.more}>Read passage →</Text>
          )}
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 22, fontWeight: "bold", marginBottom: 4 },
  subtitle: { fontSize: 13, color: "#666", marginBottom: 8 },
  error: { fontSize: 12, color: "#b3261e", marginTop: 8 },
  card: {
    marginBottom: 12,
    padding: 14,
    backgroundColor: "#f8f8f8",
    borderRadius: 12,
  },
  fact: { fontSize: 15, fontWeight: "600", marginBottom: 8 },
  source: { fontSize: 11, color: "#888", marginBottom: 4 },
  text: { fontSize: 14, lineHeight: 21, color: "#333" },
  more: { fontSize: 13, color: "#1a5fb4" },
});
