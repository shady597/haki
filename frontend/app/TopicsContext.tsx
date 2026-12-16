import React, { createContext, useContext, useEffect, useState } from "react";
import {
  ALL_TOPICS,
  TopicId,
  getFollowedTopics,
  setFollowedTopics,
} from "./storage";

interface TopicsContextValue {
  followed: TopicId[];
  toggle: (id: TopicId) => void;
  isFollowing: (id: TopicId) => boolean;
  followAll: () => void;
}

const TopicsContext = createContext<TopicsContextValue>({
  followed: ALL_TOPICS.map((t) => t.id),
  toggle: () => {},
  isFollowing: () => true,
  followAll: () => {},
});

export function TopicsProvider({ children }: { children: React.ReactNode }) {
  const [followed, setFollowed] = useState<TopicId[]>(getFollowedTopics);

  const toggle = (id: TopicId) => {
    setFollowed((prev) => {
      const next = prev.includes(id)
        ? prev.filter((t) => t !== id)
        : [...prev, id];
      setFollowedTopics(next);
      return next;
    });
  };

  const followAll = () => {
    const all = ALL_TOPICS.map((t) => t.id);
    setFollowed(all);
    setFollowedTopics(all);
  };

  const isFollowing = (id: TopicId) => followed.includes(id);

  return (
    <TopicsContext.Provider value={{ followed, toggle, isFollowing, followAll }}>
      {children}
    </TopicsContext.Provider>
  );
}

export function useTopics() {
  return useContext(TopicsContext);
}
