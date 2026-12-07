import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';


// Capture PWA install prompt early for the login portal download block.
(window as unknown as Record<string, unknown>).__ncDeferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  (window as unknown as Record<string, unknown>).__ncDeferredInstallPrompt = event;
  window.dispatchEvent(new Event('nc-install-prompt-ready'));
});
window.addEventListener('appinstalled', () => {
  (window as unknown as Record<string, unknown>).__ncDeferredInstallPrompt = null;
  window.dispatchEvent(new Event('nc-app-installed'));
});

// Full-screen, blocking update overlay (OfficeMate pattern): shown the
// moment a new version is detected; only "Update Now" dismisses it.
function showUpdateOverlay(opts: {
  title: string;
  sub: string;
  button: string;
  onUpdate: () => void;
}) {
  if (document.getElementById('nc-update-overlay')) return;
  const overlay = document.createElement('div');
  overlay.id = 'nc-update-overlay';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:99999;background:#070d18;display:flex;align-items:center;justify-content:center;padding:24px;font-family:Arial,sans-serif;color:#E2E8F0';
  const card = document.createElement('div');
  card.style.cssText =
    'width:min(92vw,400px);background:#0B1424;border:1px solid rgba(16,185,129,0.45);border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,0.7);padding:28px 24px;text-align:center';
  const title = document.createElement('div');
  title.textContent = opts.title;
  title.style.cssText = 'font-weight:700;font-size:22px;color:#FFFFFF';
  const sub = document.createElement('div');
  sub.textContent = opts.sub;
  sub.style.cssText = 'font-size:14px;color:#94A3B8;margin-top:8px;line-height:1.45';
  const btn = document.createElement('button');
  btn.textContent = opts.button;
  btn.style.cssText =
    'background:#10B981;color:#04150D;border:none;border-radius:12px;padding:13px 18px;font-weight:700;font-size:16px;cursor:pointer;width:100%;margin-top:20px';
  btn.addEventListener('click', () => {
    btn.textContent = 'Updating…';
    btn.disabled = true;
    opts.onUpdate();
  });
  card.appendChild(title);
  card.appendChild(sub);
  card.appendChild(btn);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

interface NativeAppBridge {
  getVersionCode?: () => number;
  downloadUpdate?: (apkUrl: string) => void;
  getDistributionChannel?: () => string;
}

// Native APK update check: compare installed versionCode with
// /app-version.json; Play-channel builds are skipped (Play auto-updates).
function checkNativeAppUpdate() {
  const bridge = (
    window as unknown as { NightCountDownloader?: NativeAppBridge }
  ).NightCountDownloader;
  if (
    !bridge ||
    typeof bridge.getVersionCode !== 'function' ||
    typeof bridge.downloadUpdate !== 'function'
  ) {
    return;
  }
  try {
    if (bridge.getDistributionChannel?.() === 'play') return;
  } catch {
    // Older shells have no channel method — direct installs.
  }
  let installed = 0;
  try {
    installed = bridge.getVersionCode() || 0;
  } catch {
    return;
  }
  if (!installed) return;
  void fetch(`/app-version.json?t=${Date.now()}`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then(
      (
        info: {
          versionCode?: number;
          versionName?: string;
          apkUrl?: string;
        } | null,
      ) => {
        if (
          info &&
          typeof info.versionCode === 'number' &&
          info.versionCode > installed &&
          typeof info.apkUrl === 'string'
        ) {
          const apkUrl = info.apkUrl;
          showUpdateOverlay({
            title: 'New app version available',
            sub: `Night Count State ${info.versionName ?? ''} is ready. Update now — the download will show in your notification bar, then the installer will open.`,
            button: 'Update Now',
            onUpdate: () => {
              try {
                bridge.downloadUpdate?.(apkUrl);
              } catch {
                // Native side toasts the outcome either way.
              }
              window.setTimeout(
                () => document.getElementById('nc-update-overlay')?.remove(),
                1500,
              );
            },
          });
        }
      },
    )
    .catch(() => {});
}

checkNativeAppUpdate();

// Prevent Vite preload errors from forcing automatic page reloads
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
});

if (import.meta.env.DEV) {
  // Ensure stale service workers or Workbox caches never interfere in dev mode (no auto-reload)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((reg) => reg.unregister()))
      .catch(() => {});
  }
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => keys.forEach((k) => caches.delete(k)))
      .catch(() => {});
  }
} else if (import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker?.controller);
    let reloadedForNewSw = false;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !reloadedForNewSw) {
          reloadedForNewSw = true;
          window.location.reload();
        }
      });
    }

    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        const updateSW = registerSW({
          immediate: true,
          onNeedRefresh() {
            showUpdateOverlay({
              title: 'New version available',
              sub: 'Night Count State has been updated. Update now to use the latest version.',
              button: 'Update Now',
              onUpdate: () => {
                void updateSW(true);
              },
            });
          },
          onRegisteredSW(_swUrl, registration) {
            if (!registration) return;
            void registration.update().catch(() => {});
            if (registration.waiting) {
              showUpdateOverlay({
                title: 'New version available',
                sub: 'Night Count State has been updated. Update now to use the latest version.',
                button: 'Update Now',
                onUpdate: () => {
                  void updateSW(true);
                },
              });
            }
            window.setInterval(() => {
              void registration.update().catch(() => {});
            }, 60 * 1000);
            document.addEventListener('visibilitychange', () => {
              if (document.visibilityState === 'visible') {
                void registration.update().catch(() => {});
              }
            });
          },
          onRegisterError(err) {
            console.warn('Service worker registration skipped:', err);
          },
        });
      })
      .catch(() => {});
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  (window as unknown as { __APP_MOUNTED?: boolean }).__APP_MOUNTED = true;
  const bootFallback = document.getElementById('boot-fallback');
  if (bootFallback) {
    bootFallback.remove();
  }
  createRoot(rootEl).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}
