// 내 클래식 파일 보관함: 사용자가 고른 녹음 파일 + 분석 결과를 이 브라우저(IndexedDB)에만 저장한다
//
// [한눈에 보기]
//   파일 고르기 · 끌어다 놓기 ─▶ 디코딩 ─▶ 모노 11025Hz ─▶ extractFeatures · analyzeRecording ─▶ saveRec()
//                                                                                              ├ meta : 제목 · 길이 · BPM · 박자 (목록용)
//                                                                                              └ data : 원본 파일 + 특징 + 분석 (고를 때만)
//
// [설명] 리듬 게임의 보관함(rhythm/library.ts)과 같은 방식이지만 DB를 따로 둔다 (드럼 곡 목록에 클래식이 섞이지 않게).
//   파일은 서버로 올리지 않는다. 사이트 데이터를 지우면 같이 지워진다. IndexedDB를 못 쓰면 이번 방문 동안만 메모리에.
import { fileIdOf, titleOfFile } from '../rhythm/library';
import type { Features, RecAnalysis } from './classical';

export { fileIdOf, titleOfFile };

export interface RecMeta {
  id: string;
  title: string;
  size: number;
  durationMs: number;
  bpm: number;
  meter: number;
  addedAt: number;
}

export interface RecData {
  id: string;
  blob: Blob;
  features: Features;
  analysis: RecAnalysis;
}

const DB_NAME = 'airband-classical';
const META = 'meta';
const DATA = 'data';

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memMeta = new Map<string, RecMeta>();
const memData = new Map<string, RecData>();

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
const txDone = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('저장 취소됨'));
  });

export async function listRecs(): Promise<RecMeta[]> {
  const db = await openDb();
  let list: RecMeta[] = [];
  if (db) {
    try {
      list = await done(db.transaction(META).objectStore(META).getAll() as IDBRequest<RecMeta[]>);
    } catch {
      list = [];
    }
  }
  for (const m of memMeta.values()) if (!list.some((x) => x.id === m.id)) list.push(m);
  return list.sort((a, b) => b.addedAt - a.addedAt);
}

/** 저장. 공간이 모자라면 메모리에만 두고 false */
export async function saveRec(meta: RecMeta, data: RecData): Promise<boolean> {
  memMeta.set(meta.id, meta);
  memData.set(meta.id, data);
  const db = await openDb();
  if (!db) return false;
  try {
    const tx = db.transaction([META, DATA], 'readwrite');
    tx.objectStore(META).put(meta);
    tx.objectStore(DATA).put(data);
    await txDone(tx);
    memMeta.delete(meta.id);
    memData.delete(meta.id);
    return true;
  } catch (err) {
    console.warn('클래식 파일 저장 실패 (이번 방문 동안만 유지)', err);
    return false;
  }
}

export async function loadRec(id: string): Promise<RecData | null> {
  const mem = memData.get(id);
  if (mem) return mem;
  const db = await openDb();
  if (!db) return null;
  try {
    return (await done(db.transaction(DATA).objectStore(DATA).get(id) as IDBRequest<RecData | undefined>)) ?? null;
  } catch {
    return null;
  }
}

export async function deleteRec(id: string): Promise<void> {
  memMeta.delete(id);
  memData.delete(id);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction([META, DATA], 'readwrite');
    tx.objectStore(META).delete(id);
    tx.objectStore(DATA).delete(id);
    await txDone(tx);
  } catch (err) {
    console.warn('삭제 실패', err);
  }
}

/** 박자 · BPM을 고친 뒤 분석만 다시 저장 (원본 파일은 그대로) */
export async function updateRec(meta: RecMeta, data: RecData): Promise<void> {
  await saveRec(meta, data);
}
