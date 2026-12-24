import { useCallback, useState } from "react";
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
};

export type ChatSettingsState = {
  mode: ChatMode;
  setMode: (mode: ChatMode) => void;
  // Undefined until the person makes the choice. Code never sets it for the person.
  data: DataChoice | undefined;
  setData: (data: DataChoice) => void;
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

function write(storage: SettingsStorage | null, key: string, value: string) {
  try {
    storage?.setItem(key, value);
  } catch {
    // The choice still applies to this page. It does not survive a reload.
  }
}

export function useChatSettings(storage: SettingsStorage | null): ChatSettingsState {
  const [mode, changeMode] = useState<ChatMode>(() => read(storage, CHAT_MODE_KEY, CHAT_MODES) ?? "fast");
  const [data, changeData] = useState<DataChoice | undefined>(() => read(storage, CHAT_DATA_KEY, DATA_CHOICES));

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
      write(storage, CHAT_DATA_KEY, next);
    },
    [storage],
  );

  return { mode, setMode, data, setData };
}
