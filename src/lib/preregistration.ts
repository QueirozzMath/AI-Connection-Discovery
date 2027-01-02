export type Snapshot = {
  cutoff: number;
  revision: string;
  path: string[];
  labels: string[];
  hypothesis: string;
  mechanism: string;
  prediction: string;
  terms: string[];
  model: string;
  selection: string;
  pmids: string[][];
  references: string[];
};
export async function stamp(snapshot: Snapshot) {
  const record = {
    id: crypto.randomUUID(),
    created: new Date().toISOString(),
    snapshot: structuredClone(snapshot),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(record));
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { ...record, sha256 };
}
export type Entry = Awaited<ReturnType<typeof stamp>>;
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("acd-preregistration", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("entries", { keyPath: "id" });
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB blocked"));
    req.onsuccess = () => resolve(req.result);
  });
}
export async function register(snapshot: Snapshot) {
  const item = await stamp(snapshot);
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("entries", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.objectStore("entries").add(item);
    });
    return item;
  } finally {
    db.close();
  }
}
export async function entries() {
  const db = await database();
  try {
    return await new Promise<Entry[]>((resolve, reject) => {
      const req = db.transaction("entries").objectStore("entries").getAll();
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result.sort((a, b) => b.created.localeCompare(a.created)));
    });
  } finally {
    db.close();
  }
}
