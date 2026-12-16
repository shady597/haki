import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Chunk, fetchDocChunks, prettyName } from "../api";
import { useTheme } from "../ThemeContext";
import { colors } from "../theme";
import GlassCard from "../GlassCard";

type Props = {
  source: string;
  onBack: () => void;
};

function ChunkItem({ item, index }: { item: Chunk; index: number }) {
  const anim = useRef(new Animated.Value(0)).current;
  const { theme } = useTheme();
  const c = colors(theme);

  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 360,
      delay: Math.min(index * 40, 400),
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
              outputRange: [16, 0],
            }),
          },
        ],
      }}
    >
      <GlassCard style={styles.chunkCard}>
        <Text style={[styles.paragraph, { color: c.textMuted }]}>{item.text}</Text>
      </GlassCard>
    </Animated.View>
  );
}

export default function DocReader({ source, onBack }: Props) {
  const [chunks, setChunks] = useState<Chunk[] | null>(null);
  const [error, setError]   = useState<string | null>(null);
  const { theme } = useTheme();
  const c = colors(theme);

  useEffect(() => {
    let cancelled = false;
    setChunks(null);
    setError(null);
    fetchDocChunks(source)
      .then((data) => { if (!cancelled) setChunks(data); })
      .catch((e: any) => {
        if (!cancelled) {
          setError(e.message);
          setChunks([]);
        }
      });
    return () => { cancelled = true; };
  }, [source]);

  return (
    <View style={styles.root}>
      {/* Header */}
      <GlassCard style={styles.header}>
        <Pressable
          onPress={onBack}
          style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}
        >
          <Text style={[styles.backText, { color: c.accent }]}>← Documents</Text>
        </Pressable>
        <Text style={[styles.title, { color: c.text }]}>{prettyName(source)}</Text>
      </GlassCard>

      {chunks === null ? (
        <ActivityIndicator style={{ marginTop: 32 }} color={c.accent} size="large" />
      ) : (
        <FlatList
          style={styles.list}
          data={chunks}
          keyExtractor={(item) => String(item.chunk_index)}
          contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
          ListEmptyComponent={
            <Text style={[styles.muted, { color: c.textMuted }]}>
              {error
                ? `Could not load this document (${error}).`
                : "This document has not been ingested yet."}
            </Text>
          }
          renderItem={({ item, index }) => (
            <ChunkItem item={item} index={index} />
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root:      { flex: 1 },
  header:    { margin: 16, marginBottom: 4, padding: 16 },
  back:      { marginBottom: 6 },
  backText:  { fontSize: 13, fontWeight: "500" },
  title:     { fontSize: 19, fontWeight: "700" },
  list:      { backgroundColor: "transparent" },
  chunkCard: { padding: 16, marginBottom: 10 },
  paragraph: { fontSize: 14, lineHeight: 22 },
  muted:     { fontSize: 13 },
});
