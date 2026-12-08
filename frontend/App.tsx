import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import DocReader from "./app/screens/DocReader";
import Docs from "./app/screens/Docs";
import Feed from "./app/screens/Feed";
import Home from "./app/screens/Home";

type Tab = "feed" | "ask" | "docs";

const TABS: { key: Tab; label: string }[] = [
  { key: "feed", label: "Feed" },
  { key: "ask", label: "Ask" },
  { key: "docs", label: "Documents" },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("feed");
  const [openSource, setOpenSource] = useState<string | null>(null);

  return (
    <View style={{ flex: 1, paddingTop: 40 }}>
      {openSource ? (
        <DocReader source={openSource} onBack={() => setOpenSource(null)} />
      ) : (
        <>
          <View
            style={{
              flexDirection: "row",
              borderBottomWidth: 1,
              borderBottomColor: "#ddd",
            }}
          >
            {TABS.map((t) => (
              <Pressable
                key={t.key}
                onPress={() => setTab(t.key)}
                style={{ paddingVertical: 12, paddingHorizontal: 16 }}
              >
                <Text
                  style={{
                    fontWeight: tab === t.key ? "bold" : "normal",
                    color: tab === t.key ? "#1a5fb4" : "#555",
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            ))}
          </View>
          {tab === "feed" && <Feed />}
          {tab === "ask" && <Home />}
          {tab === "docs" && <Docs onOpen={setOpenSource} />}
        </>
      )}
    </View>
  );
}
