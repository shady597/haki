import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { DocInfo, listDocuments, prettyName } from "../api";

type Props = {
  onOpen: (source: string) => void;
};

export default function Docs({ onOpen }: Props) {
  const [documents, setDocuments] = useState<DocInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listDocuments()
      .then((docs) => {
        if (!cancelled) setDocuments(docs);
      })
      .catch((e: any) => {
        if (!cancelled) {
          setError(e.message);
          setDocuments([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Text style={styles.title}>Available documents</Text>
      <Text style={styles.subtitle}>
        Every passage in Ask and Feed comes from these files.
      </Text>
      {documents === null && <ActivityIndicator />}
      {error && (
        <Text style={styles.error}>
          Could not reach the backend ({error}).
        </Text>
      )}
      {documents?.length === 0 && (
        <Text style={styles.subtitle}>Nothing ingested yet.</Text>
      )}
      {documents?.map((doc) => (
        <Pressable
          key={doc.source}
          onPress={() => onOpen(doc.source)}
          style={styles.row}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{prettyName(doc.source)}</Text>
            <Text style={styles.meta}>
              {doc.source}
              {doc.chunks > 0 ? ` · ${doc.chunks} chunks` : ""}
            </Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: "bold", marginBottom: 4 },
  subtitle: { fontSize: 13, color: "#666", marginBottom: 12 },
  error: { fontSize: 12, color: "#b3261e", marginBottom: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  name: { fontSize: 15, fontWeight: "600" },
  meta: { fontSize: 12, color: "#666", marginTop: 2 },
  chevron: { fontSize: 20, color: "#888" },
});
