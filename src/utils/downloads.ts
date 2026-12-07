// Downloads safety net + native bridge export path (OfficeMate pattern).
// Every file export MUST go through triggerFileDownload: inside the Android
// app the WebView cannot save blob: downloads, so the file is handed to the
// native bridge (window.NightCountDownloader.saveBase64File), which writes
// it to the phone's Downloads folder with a notification. A copy is also
// kept in IndexedDB so it can be re-downloaded from the Downloads page.

export interface DownloadRecord {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  createdAt: number;
  blob: Blob;
}

const DB_NAME = 'night-count-downloads';
const STORE = 'downloads';
const MAX_RECORDS = 50;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
      }),
  );
}

export async function recordDownload(
  blob: Blob,
  filename: string,
): Promise<void> {
  const record: DownloadRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    filename,
    mimeType: blob.type || 'application/octet-stream',
    size: blob.size,
    createdAt: Date.now(),
    blob,
  };
  await tx('readwrite', (s) => s.put(record));
  const all = await listDownloads();
  for (const old of all.slice(MAX_RECORDS)) {
    await deleteDownload(old.id).catch(() => {});
  }
}

export async function listDownloads(): Promise<DownloadRecord[]> {
  const all = await tx<DownloadRecord[]>('readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteDownload(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
}

export async function clearDownloads(): Promise<void> {
  await tx('readwrite', (s) => s.clear());
}

interface NativeDownloaderBridge {
  saveBase64File: (base64: string, filename: string, mimeType: string) => void;
  getVersionCode?: () => number;
  getVersionName?: () => string;
  downloadUpdate?: (apkUrl: string) => void;
  getDistributionChannel?: () => string;
}

export function getNativeDownloader(): NativeDownloaderBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    NightCountDownloader?: NativeDownloaderBridge;
  };
  return typeof w.NightCountDownloader?.saveBase64File === 'function'
    ? w.NightCountDownloader
    : null;
}

function isNativeAppShell(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  try {
    return w.Capacitor?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(blob);
  });
}

function anchorDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showAppUpdateNeeded(filename: string): void {
  if (document.getElementById('nc-app-update-needed')) return;
  const overlay = document.createElement('div');
  overlay.id = 'nc-app-update-needed';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:99998;background:rgba(3,7,17,0.88);display:flex;align-items:center;justify-content:center;padding:24px;font-family:Arial,sans-serif;color:#E2E8F0';
  const card = document.createElement('div');
  card.style.cssText =
    'width:min(92vw,400px);background:#0B1424;border:1px solid rgba(245,158,11,0.55);border-radius:18px;padding:26px 22px;text-align:center';
  const title = document.createElement('div');
  title.textContent = 'App update needed';
  title.style.cssText = 'font-weight:700;font-size:20px;color:#FFFFFF';
  const sub = document.createElement('div');
  sub.textContent = `"${filename}" is saved on the Downloads page inside the app. Update the Night Count State app to save exports directly to your phone's Downloads folder.`;
  sub.style.cssText = 'font-size:14px;color:#94A3B8;margin-top:8px;line-height:1.45';
  const btn = document.createElement('button');
  btn.textContent = 'OK';
  btn.style.cssText =
    'background:#10B981;color:#04150D;border:none;border-radius:12px;padding:12px 18px;font-weight:700;font-size:15px;cursor:pointer;width:100%;margin-top:18px';
  btn.addEventListener('click', () => overlay.remove());
  card.appendChild(title);
  card.appendChild(sub);
  card.appendChild(btn);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

export function triggerFileDownload(
  blob: Blob,
  filename: string,
  opts?: { skipRecord?: boolean },
): void {
  if (!opts?.skipRecord) {
    void recordDownload(blob, filename).catch(() => {});
  }
  const nativeDownloader = getNativeDownloader();
  if (nativeDownloader) {
    void blobToBase64(blob)
      .then((base64) =>
        nativeDownloader.saveBase64File(
          base64,
          filename,
          blob.type || 'application/octet-stream',
        ),
      )
      .catch(() => anchorDownload(blob, filename));
    return;
  }
  if (isNativeAppShell()) {
    showAppUpdateNeeded(filename);
    return;
  }
  anchorDownload(blob, filename);
}
