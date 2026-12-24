import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { askQuestionStream } from "../api";
import { useTheme } from "../ThemeContext";
import { colors } from "../theme";
import GlassCard from "../GlassCard";

const EXAMPLES = [
  "What does Article 43 say about economic and social rights?",
  "Which chapter of the Constitution contains the Bill of Rights?",
  "What are the pillars of Kenya Vision 2030?",
];

type Props = { initialQuestion?: string };

export default function Home({ initialQuestion }: Props) {
  const [question, setQuestion] = useState(initialQuestion ?? "");
  const [answer, setAnswer]     = useState<string | null>(null);
  const [sources, setSources]   = useState<string[]>([]);
  const [loading, setLoading]   = useState(false);
  const { theme } = useTheme();
  const c = colors(theme);

  // Answer card fade-in
  const answerAnim = useRef(new Animated.Value(0)).current;

  // Auto-submit when pre-filled from Feed
  useEffect(() => {
    if (initialQuestion?.trim()) {
      setTimeout(() => handleAskRef.current(initialQuestion.trim()), 100);
    }
  }, []);

  const handleAskRef = useRef<(q: string) => void>(() => {});

  const handleAsk = async (q?: string) => {
    const qText = (q ?? question).trim();
    if (!qText || loading) return;
    if (q) setQuestion(q);
    handleAskRef.current = handleAsk;
    setLoading(true);
    setAnswer("");
    setSources([]);
    answerAnim.setValue(1);
    try {
      await askQuestionStream(qText, (ev) => {
        if (ev.type === "sources") setSources(ev.sources);
        else if (ev.type === "delta") setAnswer((prev) => (prev ?? "") + ev.text);
        else if (ev.type === "error") setAnswer(`Error: ${ev.message}`);
      });
    } catch (e: any) {
      setAnswer(`Error: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.title, { color: c.text }]}>Ask Kenya's Documents</Text>
      <Text style={[styles.subtitle, { color: c.textMuted }]}>
        Constitution 2010 · Vision 2030 · Health Policy · NDC & more
      </Text>

      {/* Input card */}
      <GlassCard style={styles.inputCard}>
        <TextInput
          style={[
            styles.input,
            {
              color: c.text,
              borderColor: c.glassBorder,
            },
          ]}
          placeholderTextColor={c.textFaint}
          placeholder="Type a question…"
          value={question}
          onChangeText={setQuestion}
          multiline
          onSubmitEditing={() => handleAsk()}
        />

        {/* Example chips */}
        <View style={styles.chips}>
          {EXAMPLES.map((ex) => (
            <Pressable
              key={ex}
              onPress={() => setQuestion(ex)}
              style={({ pressed }) => [
                styles.chip,
                {
                  borderColor: c.glassBorder,
                  backgroundColor: c.accentSoft,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: c.accent }]}>{ex}</Text>
            </Pressable>
          ))}
        </View>

        {/* Ask button */}
        <Pressable
          onPress={() => handleAsk()}
          disabled={loading || !question.trim()}
          style={({ pressed }) => [
            styles.askBtn,
            {
              backgroundColor: loading || !question.trim() ? c.textFaint : c.accent,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Text style={styles.askBtnText}>
            {loading ? "Thinking…" : "Ask →"}
          </Text>
        </Pressable>
      </GlassCard>

      {loading && !answer && (
        <ActivityIndicator style={{ marginTop: 24 }} color={c.accent} size="large" />
      )}

      {answer && (
        <Animated.View
          style={{
            opacity: answerAnim,
            transform: [
              {
                translateY: answerAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [20, 0],
                }),
              },
            ],
          }}
        >
          <GlassCard style={styles.answerCard}>
            <Text style={[styles.answerText, { color: c.text }]}>
              {answer}{loading ? " ▍" : ""}
            </Text>
            {sources.length > 0 && (
              <Text style={[styles.sourcesText, { color: c.textFaint }]}>
                Sources: {sources.join(", ")}
              </Text>
            )}
          </GlassCard>
        </Animated.View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll:      { backgroundColor: "transparent" },
  content:     { padding: 16, paddingBottom: 32 },
  title:       { fontSize: 20, fontWeight: "700", marginBottom: 2 },
  subtitle:    { fontSize: 12, marginBottom: 14 },
  inputCard:   { padding: 16, marginBottom: 16 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    minHeight: 80,
    textAlignVertical: "top",
    marginBottom: 12,
  },
  chips:       { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    paddingVertical: 5,
    paddingHorizontal: 12,
  },
  chipText:    { fontSize: 11 },
  askBtn: {
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: "center",
  },
  askBtnText:  { color: "#fff", fontSize: 15, fontWeight: "700", letterSpacing: 0.3 },
  answerCard:  { padding: 18 },
  answerText:  { fontSize: 15, lineHeight: 23 },
  sourcesText: { fontSize: 11, marginTop: 10 },
});
