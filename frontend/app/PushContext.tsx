/**
 * PushContext — manages web push notification subscription.
 * On web only; no-ops on native.
 *
 * The VAPID public key must be set in EXPO_PUBLIC_VAPID_KEY env var.
 * Without it, push is silently disabled.
 */
import React, { createContext, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";
import { getPushSubscribed, setPushSubscribed } from "./storage";
import { subscribePush } from "./api";

interface PushContextValue {
  supported:   boolean;
  subscribed:  boolean;
  subscribe:   () => Promise<boolean>;
  unsubscribe: () => Promise<void>;
}

const PushContext = createContext<PushContextValue>({
  supported:   false,
  subscribed:  false,
  subscribe:   async () => false,
  unsubscribe: async () => {},
});

const VAPID_KEY = process.env.EXPO_PUBLIC_VAPID_KEY ?? "";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export function PushProvider({ children }: { children: React.ReactNode }) {
  const [supported,  setSupported]  = useState(false);
  const [subscribed, setSubscribed] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const ok = "serviceWorker" in navigator && "PushManager" in window && !!VAPID_KEY;
    setSupported(ok);
    if (ok) setSubscribed(getPushSubscribed());
  }, []);

  const subscribe = async (): Promise<boolean> => {
    if (!supported || !VAPID_KEY) return false;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly:      true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_KEY) as unknown as BufferSource,
      });
      await subscribePush(sub.toJSON() as PushSubscriptionJSON);
      setPushSubscribed(true);
      setSubscribed(true);
      return true;
    } catch (e) {
      console.warn("[Push] subscribe failed:", e);
      return false;
    }
  };

  const unsubscribe = async (): Promise<void> => {
    if (!supported) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      await sub?.unsubscribe();
      setPushSubscribed(false);
      setSubscribed(false);
    } catch (e) {
      console.warn("[Push] unsubscribe failed:", e);
    }
  };

  return (
    <PushContext.Provider value={{ supported, subscribed, subscribe, unsubscribe }}>
      {children}
    </PushContext.Provider>
  );
}

export function usePush() {
  return useContext(PushContext);
}
