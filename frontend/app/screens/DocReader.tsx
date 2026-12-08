import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Chunk, fetchDocChunks, prettyName } from "../api";

type Props = {
  source: string;
  onBack: () => void;
};

export default function DocReader({ source, onBack }: Props) {
  const [chunks, setChunks] = useState<Chunk[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setChunks(null);
    setError(null);
    fetchDocChunks(source)
      .then((data) => {
        if (!cancelled) setChunks(data);
      })
      .catch((e: any) => {
        if (!cancelled) {
          setError(e.message);
          setChunks([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [source]);

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <Pressable onPress={onBack} style={styles.back}>
          <Text style={styles.backText}>← Documents</Text>
        </Pressable>
        <Text style={styles.title}>{prettyName(source)}</Text>
      </View>
      {chunks === null ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={chunks}
          keyExtractor={(item) => String(item.chunk_index)}
          contentContainerStyle={{ padding: 16 }}
          ListEmptyComponent={
            <Text style={styles.muted}>
              {error
                ? `Could not load this document (${error}).`
                : "This document has not been ingested yet."}
            </Text>
          }
          renderItem={({ item }) => (
            <Text style={styles.paragraph}>{item.text}</Text>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { padding: 16, borderBottomWidth: 1, borderBottomColor: "#eee" },
  back: { marginBottom: 8 },
  backText: { color: "#1a5fb4", fontSize: 13 },
  title: { fontSize: 20, fontWeight: "bold" },
  paragraph: { fontSize: 14, lineHeight: 22, color: "#333", marginBottom: 12 },
  muted: { fontSize: 13, color: "#666" },
});
