"use client";

import { useSyncExternalStore } from "react";

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DATE_REFRESH_INTERVAL_MS = 60 * 1000;

function getTaipeiToday() {
  return new Date(Date.now() + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

function subscribeToDateChange(onStoreChange: () => void) {
  const intervalId = window.setInterval(onStoreChange, DATE_REFRESH_INTERVAL_MS);
  window.addEventListener("focus", onStoreChange);
  document.addEventListener("visibilitychange", onStoreChange);

  return () => {
    window.clearInterval(intervalId);
    window.removeEventListener("focus", onStoreChange);
    document.removeEventListener("visibilitychange", onStoreChange);
  };
}

export function useTaipeiToday() {
  return useSyncExternalStore(subscribeToDateChange, getTaipeiToday, () => "");
}
