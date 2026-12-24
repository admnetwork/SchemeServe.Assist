import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_MODES, type ChatMode } from "../../domain/chat/request";

// The two settings of the chat (slice 13 Task 11): Fast or Deep, and the use of personal data. The browser keeps them.
// They are settings of the person. They hold no case data, no client data, and no text of the conversation.

export const CHAT_MODE_KEY = "ss-assist.chat-mode";
export const CHAT_DATA_KEY = "ss-assist.chat-data";

// The data choices that this version has. Task 12 adds "hide". A stored value that is not in this list is no choice, so the
// chat asks again. A stored "hide" thus never turns into real data, for example after a return to this version.
const DATA_CHOICES = ["real"] as const;

export type DataChoice = (typeof DATA_CHOICES)[number];

export type SettingsStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  // Absent in a test double that never refuses a value.
  removeItem?(key: string): void;
};

export type ChatSettingsState = {
  mode: ChatMode;
  setMode: (mode: ChatMode) => void;
  // Undefined until the person makes the choice. Code never sets it for the person.
  data: DataChoice | undefined;
  setData: (data: DataChoice) => void;
  // The choice that applies now, also when another tab changed it and this page did not render yet. Each send reads it.
  dataNow: () => DataChoice | undefined;
};

// Undefined for no value, for a value that is not in the list, and for storage that throws.
function read<T extends string>(storage: SettingsStorage | null, key: string, values: readonly T[]): T | undefined {
  try {
    const stored = storage?.getItem(key);
    return values.find((value) => value === stored);
  } catch {
    return undefined;
  }
}

// False when the storage did not take the value. The choice then applies to this page only.
function write(storage: SettingsStorage | null, key: string, value: string): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    // An older value must not come back after a reload.
    try {
      storage.removeItem?.(key);
    } catch {
      // The storage refuses this too.
    }
    return false;
  }
}

export function useChatSettings(storage: SettingsStorage | null): ChatSettingsState {
  const [mode, changeMode] = useState<ChatMode>(() => read(storage, CHAT_MODE_KEY, CHAT_MODES) ?? "fast");
  const [data, changeData] = useState<DataChoice | undefined>(() => read(storage, CHAT_DATA_KEY, DATA_CHOICES));
  // The choice that the storage refused. It applies to this page until another tab stores a choice.
  const pageOnly = useRef<DataChoice | undefined>(undefined);

  const dataNow = useCallback(() => {
    const now = pageOnly.current ?? read(storage, CHAT_DATA_KEY, DATA_CHOICES);
    changeData(now);
    return now;
  }, [storage]);

  // The browser sends this event for a change in another tab. The key is null when that tab cleared the storage.
  useEffect(() => {
    const changed = ({ key, storageArea }: StorageEvent) => {
      if ((key !== CHAT_DATA_KEY && key !== null) || (storageArea !== null && storageArea !== storage)) return;
      pageOnly.current = undefined;
      dataNow();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [storage, dataNow]);

  const setMode = useCallback(
    (next: ChatMode) => {
      changeMode(next);
      write(storage, CHAT_MODE_KEY, next);
    },
    [storage],
  );
  const setData = useCallback(
    (next: DataChoice) => {
      changeData(next);
      pageOnly.current = write(storage, CHAT_DATA_KEY, next) ? undefined : next;
    },
    [storage],
  );

  return { mode, setMode, data, setData, dataNow };
}
