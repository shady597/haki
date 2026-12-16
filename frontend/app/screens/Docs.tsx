import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { DocInfo, listDocuments, prettyName } from "../api";
import { useTheme } from "../ThemeContext";
import { colors } from "../theme";
import GlassCard from "../GlassCard";

type Props = {
  onOpen: (source: string) => void;
};

function DocRow({
  doc,
  index,
  onOpen,
}: {
  doc: DocInfo;
  index: number;
  onOpen: (s: string) => void;
}) {
  const anim = useRef(new Animated.Value(0)).current;
  const { theme } = useTheme();
  const c = colors(theme);

  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 380,
      delay: Math.min(index * 55, 500),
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
              outputRange: [18, 0],
            }),
          },
        ],
      }}
    >
      <GlassCard onPress={() => onOpen(doc.source)} style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: c.text }]}>{prettyName(doc.source)}</Text>
          <Text style={[styles.meta, { color: c.textMuted }]}>
            {doc.source}
            {doc.chunks > 0 ? `  ·  ${doc.chunks} chunks` : ""}
          </Text>
        </View>
        <Text style={[styles.chevron, { color: c.textFaint }]}>›</Text>
      </GlassCard>
    </Animated.View>
  );
}

export default function Docs({ onOpen }: Props) {
  const [documents, setDocuments] = useState<DocInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { theme } = useTheme();
  const c = colors(theme);

  useEffect(() => {
    let cancelled = false;
    listDocuments()
      .then((docs) => { if (!cancelled) setDocuments(docs); })
      .catch((e: any) => {
        if (!cancelled) {
          setError(e.message);
          setDocuments([]);
        }
      });
    return () => { cancelled = true; };
  }, []);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text style={[styles.title, { color: c.text }]}>Available documents</Text>
      <Text style={[styles.subtitle, { color: c.textMuted }]}>
        Every passage in Ask and Feed comes from these files.
      </Text>

      {documents === null && <ActivityIndicator color={c.accent} />}
      {error && (
        <Text style={[styles.error, { color: c.error }]}>
          Could not reach the backend ({error}).
        </Text>
      )}
      {documents?.length === 0 && (
        <Text style={[styles.subtitle, { color: c.textMuted }]}>Nothing ingested yet.</Text>
      )}
      {documents?.map((doc, i) => (
        <DocRow key={doc.source} doc={doc} index={i} onOpen={onOpen} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll:   { backgroundColor: "transparent" },
  content:  { padding: 16, paddingBottom: 32 },
  title:    { fontSize: 20, fontWeight: "700", marginBottom: 2 },
  subtitle: { fontSize: 12, marginBottom: 14 },
  error:    { fontSize: 12, marginBottom: 8 },
  row:      { flexDirection: "row", alignItems: "center", padding: 16, marginBottom: 10 },
  name:     { fontSize: 15, fontWeight: "600", marginBottom: 2 },
  meta:     { fontSize: 12 },
  chevron:  { fontSize: 22, marginLeft: 8 },
});
