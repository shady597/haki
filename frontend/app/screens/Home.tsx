import { useState } from "react";
import {
  ActivityIndicator,
  Button,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { askQuestion } from "../api";

const EXAMPLES = [
  "What does Article 43 say about economic and social rights?",
  "Which chapter of the Constitution contains the Bill of Rights?",
  "What are the pillars of Kenya Vision 2030?",
];

export default function Home() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const handleAsk = async () => {
    if (!question.trim() || loading) return;
    setLoading(true);
    setAnswer(null);
    setSources([]);
    try {
      const result = await askQuestion(question.trim());
      setAnswer(result.answer);
      setSources(result.sources);
    } catch (e: any) {
      setAnswer(`Error: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Text style={{ fontSize: 22, fontWeight: "bold", marginBottom: 4 }}>
        Ask Kenya's Public Documents
      </Text>
      <Text style={{ color: "#666", marginBottom: 12 }}>
        Constitution of Kenya 2010 · Kenya Vision 2030
      </Text>
      <TextInput
        style={{
          borderWidth: 1,
          borderColor: "#ccc",
          padding: 10,
          marginBottom: 8,
          borderRadius: 8,
          minHeight: 72,
        }}
        placeholder="Type a question…"
        value={question}
        onChangeText={setQuestion}
        multiline
      />
      <Button title="Ask" onPress={handleAsk} disabled={loading} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8 }}>
        {EXAMPLES.map((ex) => (
          <Text
            key={ex}
            onPress={() => setQuestion(ex)}
            style={{ fontSize: 12, color: "#1a5fb4", marginRight: 12, marginTop: 6 }}
          >
            {ex}
          </Text>
        ))}
      </View>
      {loading && <ActivityIndicator style={{ marginTop: 16 }} />}
      {answer && (
        <View style={{ marginTop: 16 }}>
          <Text style={{ fontSize: 15, lineHeight: 22 }}>{answer}</Text>
          {sources.length > 0 && (
            <Text style={{ marginTop: 8, fontSize: 12, color: "#666" }}>
              Sources: {sources.join(", ")}
            </Text>
          )}
        </View>
      )}
    </ScrollView>
  );
}
