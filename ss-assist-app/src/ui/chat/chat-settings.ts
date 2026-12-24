import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_MODES, type ChatMode } from "../../domain/chat/request";

// The two settings of the chat (slice 13 Task 11): Fast or Deep, and the use of personal data. The browser keeps them.
// They are settings of the person. They hold no case data, no client data, and no text of the conversation.

export const CHAT_MODE_KEY = "ss-assist.chat-mode";
export const CHAT_DATA_KEY = "ss-assist.chat-data";

// The data choices that this version has. A stored value that is not in this list is no choice, so the chat asks again. Such a
// value thus never turns into real data.
const DATA_CHOICES = ["real", "hide"] as const;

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
  // Why a change to this choice asks first: it removes work of the person (slice 13 Task 44). Undefined for a change that does not.
  asks?: (next: DataChoice) => string | undefined;
  // Called before a change that the person agreed to.
  onAgreed?: () => void;
};

// The stored form of a data choice. With an owner, it names the user who made the choice, by ids only. Another user of the same
// browser then has no choice, and makes one (slice 13 Task 14). Nic decides if this stays. To remove it, give no owner.
const stored = (data: DataChoice, owner: string | undefined): string => (owner === undefined ? data : `${data} ${owner}`);

function readData(storage: SettingsStorage | null, owner: string | undefined): DataChoice | undefined {
  const value = read(storage, CHAT_DATA_KEY, DATA_CHOICES.map((data) => stored(data, owner)));
  return DATA_CHOICES.find((data) => stored(data, owner) === value);
}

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

// owner names the signed-in user: the environment, the account id, and the user id. It holds no name and no email.
export function useChatSettings(storage: SettingsStorage | null, owner?: string): ChatSettingsState {
  const [mode, changeMode] = useState<ChatMode>(() => read(storage, CHAT_MODE_KEY, CHAT_MODES) ?? "fast");
  const [data, changeData] = useState<DataChoice | undefined>(() => readData(storage, owner));
  // The choice that the storage refused. It applies to this page until another tab stores a choice.
  const pageOnly = useRef<DataChoice | undefined>(undefined);

  const dataNow = useCallback(() => {
    const now = pageOnly.current ?? readData(storage, owner);
    changeData(now);
    return now;
  }, [storage, owner]);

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
      pageOnly.current = write(storage, CHAT_DATA_KEY, stored(next, owner)) ? undefined : next;
    },
    [storage, owner],
  );

  return { mode, setMode, data, setData, dataNow };
}
