type Store<K, V> = { get(key: K): V | undefined; set(key: K, value: V): unknown };

export function cached<K, V>(store: Store<K, V>, key: K, make: (key: K) => V): V {
  let value = store.get(key);
  if (value === undefined) {
    value = make(key);
    store.set(key, value);
  }
  return value;
}
