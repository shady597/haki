import { useRef } from "react";
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ALL_TOPICS } from "../storage";
import { useTopics } from "../TopicsContext";
import { useTheme } from "../ThemeContext";
import { colors } from "../theme";
import GlassCard from "../GlassCard";
import { usePush } from "../PushContext";

function TopicChip({
  topic,
  active,
  onToggle,
}: {
  topic: typeof ALL_TOPICS[number];
  active: boolean;
  onToggle: () => void;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const { theme } = useTheme();
  const c = colors(theme);

  const press = () => {
    Animated.sequence([
      Animated.timing(scale, { toValue: 0.92, duration: 80, useNativeDriver: true, easing: Easing.out(Easing.cubic) }),
      Animated.timing(scale, { toValue: 1,    duration: 120, useNativeDriver: true, easing: Easing.out(Easing.cubic) }),
    ]).start();
    onToggle();
  };

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        onPress={press}
        style={[
          styles.chip,
          {
            backgroundColor: active ? c.accent : c.glassBg,
            borderColor:     active ? c.accent : c.glassBorder,
          },
        ]}
      >
        <Text style={styles.chipEmoji}>{topic.emoji}</Text>
        <Text style={[styles.chipLabel, { color: active ? "#fff" : c.textMuted }]}>
          {topic.label}
        </Text>
        {active && <Text style={styles.chipCheck}>✓</Text>}
      </Pressable>
    </Animated.View>
  );
}

export default function Topics() {
  const { followed, toggle, followAll } = useTopics();
  const { theme } = useTheme();
  const c = colors(theme);
  const { supported, subscribed, subscribe, unsubscribe } = usePush();

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text style={[styles.title, { color: c.text }]}>Your Topics</Text>
      <Text style={[styles.sub, { color: c.textMuted }]}>
        The feed shows items that match the topics you follow. Tap to toggle.
      </Text>

      <View style={styles.grid}>
        {ALL_TOPICS.map((topic) => (
          <TopicChip
            key={topic.id}
            topic={topic}
            active={followed.includes(topic.id)}
            onToggle={() => toggle(topic.id)}
          />
        ))}
      </View>

      {followed.length < ALL_TOPICS.length && (
        <Pressable
          onPress={followAll}
          style={({ pressed }) => [
            styles.followAll,
            { borderColor: c.glassBorder, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Text style={[styles.followAllText, { color: c.accent }]}>Follow all topics</Text>
        </Pressable>
      )}

      <GlassCard style={styles.infoCard}>
        <Text style={[styles.infoText, { color: c.textMuted }]}>
          {followed.length} of {ALL_TOPICS.length} topics followed.
          The feed tab shows a badge when new items arrive matching your topics.
        </Text>
      </GlassCard>

      {/* Push notifications opt-in */}
      {supported && (
        <GlassCard style={[styles.infoCard, { marginTop: 12 }]}>
          <Text style={[styles.infoTitle, { color: c.text }]}>
            🔔 Breaking civic alerts
          </Text>
          <Text style={[styles.infoText, { color: c.textMuted }]}>
            Get notified when major news drops — budget announcements, court rulings,
            election updates — without opening the app.
          </Text>
          <Pressable
            onPress={() => subscribed ? unsubscribe() : subscribe()}
            style={({ pressed }) => [
              styles.pushBtn,
              {
                backgroundColor: subscribed ? c.accentSoft : c.accent,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text style={[styles.pushBtnText, { color: subscribed ? c.accent : "#fff" }]}>
              {subscribed ? "✓ Notifications on — tap to turn off" : "Turn on notifications"}
            </Text>
          </Pressable>
        </GlassCard>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll:   { backgroundColor: "transparent" },
  content:  { padding: 16, paddingBottom: 40 },
  title:    { fontSize: 20, fontWeight: "700", marginBottom: 4 },
  sub:      { fontSize: 12, marginBottom: 20, lineHeight: 18 },
  grid:     { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 20 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 24,
    borderWidth: 1,
  },
  chipEmoji: { fontSize: 16 },
  chipLabel: { fontSize: 13, fontWeight: "500" },
  chipCheck: { fontSize: 11, color: "#fff", marginLeft: 2 },
  followAll: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginBottom: 20,
  },
  followAllText: { fontSize: 13 },
  infoCard:  { padding: 14 },
  infoTitle: { fontSize: 14, fontWeight: "700", marginBottom: 6 },
  infoText:  { fontSize: 12, lineHeight: 18 },
  pushBtn:   { marginTop: 12, borderRadius: 14, paddingVertical: 11, alignItems: "center" },
  pushBtnText: { fontSize: 13, fontWeight: "600" },
});
