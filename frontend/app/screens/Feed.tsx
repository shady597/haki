import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Image,
  Linking,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  FeedItem,
  ExplainResponse,
  WeeklyDigest,
  feedImageUrl,
  fetchFeed,
  fetchWeeklyDigest,
  explainItem,
  itemId,
  prettyName,
  readingTime,
} from "../api";
import { useTheme } from "../ThemeContext";
import { colors } from "../theme";
import { useTopics } from "../TopicsContext";
import {
  ALL_TOPICS,
  Bookmark,
  getSeenIds,
  isBookmarked,
  markSeen,
  removeBookmark,
  saveBookmark,
} from "../storage";
import GlassCard from "../GlassCard";

// ─── Animated card wrapper ────────────────────────────────────────────────────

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
      delay: Math.min(index * 55, 550),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, []);
  return (
    <Animated.View
      style={{
        opacity: anim,
        transform: [{
          translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }),
        }],
      }}
    >
      <GlassCard onPress={onPress} style={styles.card}>
        {children}
      </GlassCard>
    </Animated.View>
  );
}

// ─── Weekly digest card ───────────────────────────────────────────────────────

function DigestCard({ digest }: { digest: WeeklyDigest }) {
  const [expanded, setExpanded] = useState(false);
  const { theme } = useTheme();
  const c = colors(theme);
  return (
    <GlassCard
      onPress={() => setExpanded((e) => !e)}
      style={[styles.card, styles.digestCard, { borderColor: c.accent }]}
    >
      <View style={styles.digestHeader}>
        <Text style={styles.digestIcon}>📋</Text>
        <View style={{ flex: 1 }}>
          <Text style={[styles.digestTitle, { color: c.accent }]}>This Week in Kenya</Text>
          <Text style={[styles.digestMeta, { color: c.textFaint }]}>
            {digest.item_count} stories · AI summary
          </Text>
        </View>
        <Text style={[styles.chevron, { color: c.textFaint }]}>
          {expanded ? "▲" : "▼"}
        </Text>
      </View>
      {expanded && (
        <Text style={[styles.digestBody, { color: c.textMuted }]}>
          {digest.summary}
        </Text>
      )}
    </GlassCard>
  );
}

// ─── Single feed card ─────────────────────────────────────────────────────────

function FeedCard({
  item,
  index,
  onAskAbout,
}: {
  item: FeedItem;
  index: number;
  onAskAbout: (fact: string, text: string) => void;
}) {
  const { theme } = useTheme();
  const c = colors(theme);

  const id = itemId(item.source, item.text);
  const [expanded,  setExpanded]  = useState(false);
  const [bookmarked, setBookmarked] = useState(() => isBookmarked(id));
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [imgError,  setImgError]  = useState(false);

  const explainAnim = useRef(new Animated.Value(0)).current;

  const toggleBookmark = () => {
    if (bookmarked) {
      removeBookmark(id);
      setBookmarked(false);
    } else {
      const bm: Bookmark = {
        id,
        fact:     item.fact,
        text:     item.text,
        source:   item.is_scraped ? item.source : prettyName(item.source),
        url:      item.url,
        savedAt:  Date.now(),
      };
      saveBookmark(bm);
      setBookmarked(true);
    }
  };

  const handleShare = async () => {
    const msg = `${item.fact}\n\nSource: ${item.is_scraped ? item.source : prettyName(item.source)}${item.url ? "\n" + item.url : ""}`;
    if (Platform.OS === "web") {
      if (navigator.share) {
        await navigator.share({ title: item.fact, text: msg });
      } else {
        await navigator.clipboard?.writeText(msg);
      }
    } else {
      await Share.share({ message: msg });
    }
  };

  const handleExplain = async () => {
    if (explanation) {
      setExpanded(true);
      return;
    }
    setExplaining(true);
    setExpanded(true);
    explainAnim.setValue(0);
    try {
      const res: ExplainResponse = await explainItem(item.text, item.fact);
      setExplanation(res.explanation);
      Animated.timing(explainAnim, {
        toValue: 1, duration: 400,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } catch {
      setExplanation("Could not load explanation. Please try again.");
      explainAnim.setValue(1);
    } finally {
      setExplaining(false);
    }
  };

  const sourceLabel = item.is_scraped ? item.source : prettyName(item.source);
  const mins = readingTime(item.text);
  const imageUrl = item.image_url && !imgError ? feedImageUrl(item.image_url) : null;

  // Topic labels for this item
  const topicLabels = (item.topics ?? [])
    .map((tid) => ALL_TOPICS.find((t) => t.id === tid))
    .filter(Boolean) as typeof ALL_TOPICS[number][];

  return (
    <AnimatedCard index={index} onPress={() => setExpanded((e) => !e)}>
      {/* Header image */}
      {imageUrl && (
        <View style={styles.imgWrapper}>
          <Image
            source={{ uri: imageUrl }}
            style={styles.headerImg}
            resizeMode="cover"
            onError={() => setImgError(true)}
          />
          {/* gradient overlay at bottom of image */}
          <View style={styles.imgOverlay} />
        </View>
      )}

      {/* Source row */}
      <View style={styles.cardHeader}>
        <Text style={[styles.source, { color: c.textFaint }]} numberOfLines={1}>
          {sourceLabel}
        </Text>
        {item.is_scraped && (
          <View style={[styles.liveBadge, { borderColor: c.accent, backgroundColor: c.accentSoft }]}>
            <Text style={[styles.liveText, { color: c.accent }]}>LIVE</Text>
          </View>
        )}
        <Text style={[styles.readTime, { color: c.textFaint }]}>{mins} min read</Text>
      </View>

      {/* Topic chips */}
      {topicLabels.length > 0 && (
        <View style={styles.topicRow}>
          {topicLabels.map((t) => (
            <View key={t.id} style={[styles.topicChip, { backgroundColor: c.accentSoft }]}>
              <Text style={[styles.topicChipText, { color: c.accent }]}>
                {t.emoji} {t.label}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Headline */}
      {item.fact ? (
        <Text style={[styles.fact, { color: c.text }]}>{item.fact}</Text>
      ) : null}

      {/* Passage */}
      {expanded || !item.fact ? (
        <Text style={[styles.text, { color: c.textMuted }]}>{item.text}</Text>
      ) : (
        <Text style={[styles.more, { color: c.accent }]}>Read passage →</Text>
      )}

      {/* Explanation */}
      {explaining && (
        <View style={styles.explainLoading}>
          <ActivityIndicator size="small" color={c.accent} />
          <Text style={[styles.explainLoadingText, { color: c.textMuted }]}>
            Explaining what this means for you…
          </Text>
        </View>
      )}
      {explanation && (
        <Animated.View style={{ opacity: explainAnim }}>
          <View style={[styles.explanationBox, { backgroundColor: c.accentSoft, borderColor: c.glassBorder }]}>
            <Text style={[styles.explanationLabel, { color: c.accent }]}>
              💡 What this means for you
            </Text>
            <Text style={[styles.explanationText, { color: c.text }]}>
              {explanation}
            </Text>
          </View>
        </Animated.View>
      )}

      {/* External link */}
      {expanded && item.is_scraped && item.url ? (
        <Text
          style={[styles.link, { color: c.accent }]}
          onPress={(e) => { e.stopPropagation?.(); Linking.openURL(item.url!); }}
        >
          View on {new URL(item.url).hostname} ↗
        </Text>
      ) : null}

      {/* Action row */}
      <View style={styles.actions}>
        <Pressable
          onPress={(e) => { e.stopPropagation?.(); handleExplain(); }}
          style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.actionIcon, { color: c.accent }]}>💡</Text>
          <Text style={[styles.actionLabel, { color: c.textMuted }]}>Explain</Text>
        </Pressable>

        <Pressable
          onPress={(e) => { e.stopPropagation?.(); onAskAbout(item.fact, item.text); }}
          style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.actionIcon, { color: c.accent }]}>💬</Text>
          <Text style={[styles.actionLabel, { color: c.textMuted }]}>Ask about this</Text>
        </Pressable>

        <Pressable
          onPress={(e) => { e.stopPropagation?.(); handleShare(); }}
          style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.actionIcon, { color: c.accent }]}>↗</Text>
          <Text style={[styles.actionLabel, { color: c.textMuted }]}>Share</Text>
        </Pressable>

        <Pressable
          onPress={(e) => { e.stopPropagation?.(); toggleBookmark(); }}
          style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.actionIcon, { color: bookmarked ? c.accent : c.textFaint }]}>
            {bookmarked ? "🔖" : "🔖"}
          </Text>
          <Text style={[styles.actionLabel, { color: bookmarked ? c.accent : c.textMuted }]}>
            {bookmarked ? "Saved" : "Save"}
          </Text>
        </Pressable>
      </View>
    </AnimatedCard>
  );
}

// ─── Main Feed screen ─────────────────────────────────────────────────────────

type Props = {
  onAskAbout: (question: string) => void;
};

export default function Feed({ onAskAbout }: Props) {
  const [items,   setItems]   = useState<FeedItem[] | null>(null);
  const [error,   setError]   = useState<string | null>(null);
  const [digest,  setDigest]  = useState<WeeklyDigest | null>(null);
  const [unread,  setUnread]  = useState(0);
  const [activeTopicFilter, setActiveTopicFilter] = useState<string | null>(null);
  const { theme } = useTheme();
  const c = colors(theme);
  const { followed } = useTopics();

  const load = () => {
    // Keep the current cards on screen while refreshing; only the first
    // load shows the full-screen spinner.
    setError(null);

    const topicsParam = followed.length < 12
      ? followed.join(",")
      : "";

    fetchFeed(20)
      .then((data) => {
        setItems(data);
        // Count unseen items
        const seen = getSeenIds();
        const unseenIds = data
          .map((it) => itemId(it.source, it.text))
          .filter((id) => !seen.has(id));
        setUnread(unseenIds.length);
        // Mark all as seen after a brief delay (user has seen the feed)
        setTimeout(() => markSeen(unseenIds), 3000);
      })
      .catch((e: any) => { setError(e.message); setItems([]); });

    fetchWeeklyDigest()
      .then(setDigest)
      .catch(() => {}); // digest is optional — fail silently
  };

  useEffect(load, []);

  // Filter items by active topic chip
  const displayed = items
    ? activeTopicFilter
      ? items.filter((it) => (it.topics ?? []).includes(activeTopicFilter))
      : items
    : null;

  if (displayed === null) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={c.accent} size="large" />
      </View>
    );
  }

  return (
    <FlatList
      style={styles.list}
      data={displayed}
      keyExtractor={(item, i) => `${item.source}_${item.chunk_index}_${i}`}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      ListHeaderComponent={
        <View style={{ marginBottom: 8 }}>
          <View style={styles.feedTitleRow}>
            <View>
              <Text style={[styles.title, { color: c.text }]}>Kenya Government Feed</Text>
              <Text style={[styles.subtitle, { color: c.textMuted }]}>
                Live updates · Documents corpus
              </Text>
            </View>
            {unread > 0 && (
              <View style={[styles.unreadBadge, { backgroundColor: c.accent }]}>
                <Text style={styles.unreadText}>{unread}</Text>
              </View>
            )}
          </View>

          {error && (
            <Text style={[styles.error, { color: c.error }]}>
              Could not reach the backend ({error}).
            </Text>
          )}

          {/* Topic filter chips */}
          <View style={styles.filterRow}>
            <Pressable
              onPress={load}
              style={({ pressed }) => [
                styles.filterChip,
                { borderColor: c.glassBorder, opacity: pressed ? 0.7 : 1,
                  backgroundColor: !activeTopicFilter ? c.accentSoft : "transparent" },
              ]}
            >
              <Text style={[styles.filterChipText, { color: !activeTopicFilter ? c.accent : c.textMuted }]}>
                All
              </Text>
            </Pressable>
            {ALL_TOPICS.filter((t) => followed.includes(t.id)).map((topic) => (
              <Pressable
                key={topic.id}
                onPress={() => setActiveTopicFilter(
                  activeTopicFilter === topic.id ? null : topic.id
                )}
                style={({ pressed }) => [
                  styles.filterChip,
                  {
                    borderColor: c.glassBorder,
                    opacity: pressed ? 0.7 : 1,
                    backgroundColor: activeTopicFilter === topic.id ? c.accentSoft : "transparent",
                  },
                ]}
              >
                <Text style={styles.filterChipEmoji}>{topic.emoji}</Text>
                <Text style={[styles.filterChipText, {
                  color: activeTopicFilter === topic.id ? c.accent : c.textMuted,
                }]}>
                  {topic.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* Weekly digest */}
          {digest && <DigestCard digest={digest} />}
        </View>
      }
      ListEmptyComponent={
        <Text style={[styles.subtitle, { color: c.textMuted }]}>
          {activeTopicFilter
            ? "No items match this topic yet. Try refreshing or selecting another topic."
            : "Nothing yet — start the backend and trigger POST /scrape or run ingest."}
        </Text>
      }
      renderItem={({ item, index }) => (
        <FeedCard
          item={item}
          index={index}
          onAskAbout={(fact, text) => {
            const q = `Explain this to me in simple terms and what it means for ordinary Kenyans: "${fact}"`;
            onAskAbout(q);
          }}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  list:        { backgroundColor: "transparent" },
  center:      { flex: 1, alignItems: "center", justifyContent: "center" },
  feedTitleRow:{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 4 },
  title:       { fontSize: 20, fontWeight: "700", marginBottom: 2 },
  subtitle:    { fontSize: 12, marginBottom: 8 },
  error:       { fontSize: 12, marginTop: 6, marginBottom: 8 },
  unreadBadge: { borderRadius: 12, minWidth: 24, height: 24, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  unreadText:  { color: "#fff", fontSize: 11, fontWeight: "700" },
  filterRow:   { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 },
  filterChip:  { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 20, paddingVertical: 5, paddingHorizontal: 10 },
  filterChipEmoji: { fontSize: 12 },
  filterChipText:  { fontSize: 11 },
  // Digest
  digestCard:  { marginBottom: 14, padding: 14, borderWidth: 1 },
  digestHeader:{ flexDirection: "row", alignItems: "center", gap: 10 },
  digestIcon:  { fontSize: 22 },
  digestTitle: { fontSize: 14, fontWeight: "700" },
  digestMeta:  { fontSize: 11, marginTop: 1 },
  chevron:     { fontSize: 14 },
  digestBody:  { fontSize: 13, lineHeight: 20, marginTop: 12 },
  // Card
  card:        { marginBottom: 12, padding: 0, overflow: "hidden" },
  imgWrapper:  { width: "100%", height: 160, position: "relative" },
  headerImg:   { width: "100%", height: 160 },
  imgOverlay:  {
    position: "absolute", bottom: 0, left: 0, right: 0, height: 60,
    // gradient via background — web gets this, native gracefully renders without
    // @ts-ignore
    background: "linear-gradient(to bottom, transparent, rgba(0,0,0,0.5))",
  },
  cardHeader:  { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, paddingTop: 14, marginBottom: 4 },
  source:      { fontSize: 11, flex: 1 },
  liveBadge:   { borderWidth: 1, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2 },
  liveText:    { fontSize: 9, fontWeight: "700", letterSpacing: 0.6 },
  readTime:    { fontSize: 10 },
  topicRow:    { flexDirection: "row", flexWrap: "wrap", gap: 5, paddingHorizontal: 16, marginBottom: 8 },
  topicChip:   { borderRadius: 12, paddingVertical: 3, paddingHorizontal: 8 },
  topicChipText: { fontSize: 10 },
  fact:        { fontSize: 15, fontWeight: "600", marginBottom: 8, lineHeight: 22, paddingHorizontal: 16 },
  text:        { fontSize: 14, lineHeight: 21, paddingHorizontal: 16, marginBottom: 8 },
  more:        { fontSize: 13, paddingHorizontal: 16, marginBottom: 8 },
  link:        { fontSize: 12, paddingHorizontal: 16, marginBottom: 8, textDecorationLine: "underline" },
  explainLoading: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, marginBottom: 8 },
  explainLoadingText: { fontSize: 12 },
  explanationBox:  { marginHorizontal: 16, marginBottom: 10, padding: 12, borderRadius: 10, borderWidth: 1 },
  explanationLabel:{ fontSize: 11, fontWeight: "700", marginBottom: 6 },
  explanationText: { fontSize: 13, lineHeight: 20 },
  actions:     { flexDirection: "row", paddingHorizontal: 10, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,0.08)", gap: 2 },
  actionBtn:   { flex: 1, alignItems: "center", gap: 3, paddingVertical: 4 },
  actionIcon:  { fontSize: 14 },
  actionLabel: { fontSize: 9, letterSpacing: 0.1 },
});
