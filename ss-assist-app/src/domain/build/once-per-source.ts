// The choices view builds the scheme again for each change of the person (slice 11 Task 25). A workbook can have 14,000
// answer rows and 7,000 triggers, so the work that depends only on the source runs one time for each source object. The
// read gives the source, and no code changes it after that. The value goes when the source goes.
export function oncePer<Key extends object, Value>(make: (key: Key) => Value): (key: Key) => Value {
  const made = new WeakMap<Key, { value: Value }>();
  return (key) => {
    const found = made.get(key) ?? { value: make(key) };
    made.set(key, found);
    return found.value;
  };
}

// The last value, while each input is the same one. A changed input makes the value again.
export function lastOf<Value>(): (inputs: readonly unknown[], make: () => Value) => Value {
  let last: { inputs: readonly unknown[]; value: Value } | undefined;
  return (inputs, make) => {
    if (last === undefined || last.inputs.length !== inputs.length || !inputs.every((input, index) => input === last?.inputs[index])) last = { inputs, value: make() };
    return last.value;
  };
}
