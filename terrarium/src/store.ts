/** Saved terrariums. Files on a phone, IndexedDB in a browser, memory if a browser allows neither. */
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

export interface Meta { id: string; name: string; container: string; day: number; census: string; updated: number; thumb: string }
interface Backend { all(): Promise<Meta[]>; read(id: string): Promise<string | null>; write(m: Meta, json: string): Promise<void>; meta(m: Meta): Promise<void>; remove(id: string): Promise<void> }

class Files implements Backend {
  private o = { directory: Directory.Data, encoding: Encoding.UTF8 } as const;
  private put(path: string, data: string) { return Filesystem.writeFile({ path, data, recursive: true, ...this.o }); }
  async all() {
    const r = await Filesystem.readdir({ path: 'terrariums', directory: Directory.Data }).catch(() => ({ files: [] })); const out: Meta[] = [];
    for (const f of r.files) if (f.name.endsWith('.meta.json')) try { out.push(JSON.parse((await Filesystem.readFile({ path: `terrariums/${f.name}`, ...this.o })).data as string)); } catch { /* skip a damaged entry rather than lose the shelf */ }
    return out;
  }
  async read(id: string) { for (const ext of ['json', 'bak.json']) try { const s = (await Filesystem.readFile({ path: `terrariums/${id}.${ext}`, ...this.o })).data as string; JSON.parse(s); return s; } catch { /* fall back to the previous save */ } return null; }
  async write(m: Meta, json: string) {
    // keep the last good save until the new one is safely down
    await Filesystem.copy({ from: `terrariums/${m.id}.json`, to: `terrariums/${m.id}.bak.json`, directory: Directory.Data, toDirectory: Directory.Data }).catch(() => {});
    await this.put(`terrariums/${m.id}.json`, json); await this.meta(m);
  }
  async meta(m: Meta) { await this.put(`terrariums/${m.id}.meta.json`, JSON.stringify(m)); }
  async remove(id: string) { for (const e of ['json', 'bak.json', 'meta.json']) await Filesystem.deleteFile({ path: `terrariums/${id}.${e}`, directory: Directory.Data }).catch(() => {}); }
}
class Idb implements Backend {
  constructor(private db: IDBDatabase) {}
  static open() { return new Promise<Idb>((ok, no) => { const r = indexedDB.open('terrarium', 1); r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('world'); }; r.onsuccess = () => ok(new Idb(r.result)); r.onerror = () => no(r.error); }); }
  private run<T>(mode: IDBTransactionMode, f: (m: IDBObjectStore, w: IDBObjectStore) => IDBRequest<T> | void) { return new Promise<T>((ok, no) => { const t = this.db.transaction(['meta', 'world'], mode), r = f(t.objectStore('meta'), t.objectStore('world')); t.oncomplete = () => ok(r ? r.result : (undefined as T)); t.onerror = t.onabort = () => no(t.error); }); }
  all() { return this.run<Meta[]>('readonly', (m) => m.getAll()); }
  async read(id: string) { return (await this.run<string>('readonly', (_, w) => w.get(id))) ?? null; }
  async write(x: Meta, json: string) { await this.run('readwrite', (m, w) => { m.put(x); w.put(json, x.id); }); }
  async meta(x: Meta) { await this.run('readwrite', (m) => { m.put(x); }); }
  async remove(id: string) { await this.run('readwrite', (m, w) => { m.delete(id); w.delete(id); }); }
}
class Memory implements Backend {
  private m = new Map<string, [Meta, string]>();
  async all() { return [...this.m.values()].map((x) => x[0]); } async read(id: string) { return this.m.get(id)?.[1] ?? null; } async write(x: Meta, j: string) { this.m.set(x.id, [x, j]); } async meta(x: Meta) { const e = this.m.get(x.id); if (e) e[0] = x; } async remove(id: string) { this.m.delete(id); }
}
export class Store {
  persistent = true; private b!: Backend;
  async open() { if (Capacitor.isNativePlatform()) this.b = new Files(); else try { this.b = await Idb.open(); navigator.storage?.persist?.().catch(() => {}); } catch { this.b = new Memory(); this.persistent = false; } return this; }
  async all() { return (await this.b.all()).sort((a, b) => b.updated - a.updated); }
  read(id: string) { return this.b.read(id); } write(m: Meta, j: string) { return this.b.write(m, j); } meta(m: Meta) { return this.b.meta(m); } remove(id: string) { return this.b.remove(id); }
}
export interface Prefs { quality: string; scene: string; dof: boolean; away: boolean; last: string; met: boolean; logos: boolean; /** what the governor settled on last time */ tuned?: { q: string; trim: number; dyn: number } }
const DEF: Prefs = { quality: '', scene: 'forest', dof: true, away: false, last: '', met: false, logos: true };
export function loadPrefs(): Prefs { try { return { ...DEF, ...JSON.parse(localStorage.getItem('terrarium.prefs') ?? '{}') }; } catch { return { ...DEF }; } }
export function savePrefs(p: Prefs) { try { localStorage.setItem('terrarium.prefs', JSON.stringify(p)); } catch { /* private browsing */ } }
