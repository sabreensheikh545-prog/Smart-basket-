import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export type StatusBarTone = 'dark-bg' | 'light-bg';

const ANDROID_FALLBACK_TOP_PX = 32;
const ANDROID_FALLBACK_BOTTOM_PX = 24;

function measureCssLengthPx(cssExpression: string): number {
  if (typeof document === 'undefined' || !document.body) return 0;
  const probe = document.createElement('div');
  probe.style.position = 'fixed';
  probe.style.top = '0';
  probe.style.left = '0';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.height = cssExpression;
  document.body.appendChild(probe);
  const measured = probe.getBoundingClientRect().height || 0;
  document.body.removeChild(probe);
  return measured;
}

/**
 * Probes native env(safe-area-inset-*) and Capacitor 8 SystemBars --safe-area-inset-*
 * values on Android WebViews. If Android edge-to-edge is active but the WebView reports
 * 0px for either inset, sets a safe floor fallback via --sb-safe-top-fallback /
 * --sb-safe-bottom-fallback so top headers never overlap clock/battery icons and bottom
 * buttons never sit behind Android navigation buttons.
 */
function syncNativeSafeAreaFallbacks(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  const isNative = Capacitor.isNativePlatform();
  const platform = Capacitor.getPlatform();

  root.classList.toggle('capacitor-native', isNative);
  root.classList.toggle('capacitor-android', isNative && platform === 'android');
  root.classList.toggle('capacitor-ios', isNative && platform === 'ios');

  if (!isNative || platform !== 'android') {
    root.style.setProperty('--sb-safe-top-fallback', '0px');
    root.style.setProperty('--sb-safe-bottom-fallback', '0px');
    return;
  }

  const nativeTop = measureCssLengthPx(
    'max(env(safe-area-inset-top, 0px), var(--safe-area-inset-top, 0px))'
  );
  const nativeBottom = measureCssLengthPx(
    'max(env(safe-area-inset-bottom, 0px), var(--safe-area-inset-bottom, 0px))'
  );

  root.style.setProperty(
    '--sb-safe-top-fallback',
    nativeTop >= 12 ? '0px' : `${ANDROID_FALLBACK_TOP_PX}px`
  );
  root.style.setProperty(
    '--sb-safe-bottom-fallback',
    nativeBottom >= 8 ? '0px' : `${ANDROID_FALLBACK_BOTTOM_PX}px`
  );
}

/**
 * Updates Capacitor StatusBar and SystemBars appearance to match the active screen header.
 */
export function applySystemBarsAppearance(
  tone: StatusBarTone = 'dark-bg',
  backgroundColor = '#2874F0'
): void {
  if (!Capacitor.isNativePlatform()) return;

  const isDarkBg = tone === 'dark-bg';
  StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
  StatusBar.setBackgroundColor({ color: backgroundColor }).catch(() => {});
  StatusBar.setStyle({ style: isDarkBg ? Style.Dark : Style.Light }).catch(() => {});

  SystemBars.setStyle({
    style: isDarkBg ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
    bar: SystemBarType.StatusBar,
  }).catch(() => {});

  SystemBars.setStyle({
    style: SystemBarsStyle.Light,
    bar: SystemBarType.NavigationBar,
  }).catch(() => {});
}

/**
 * Initializes Capacitor StatusBar/SystemBars and Android edge-to-edge safe-area fallback probing.
 * Returns a cleanup callback suitable for React useEffect.
 */
export function initMobileSafeArea(): () => void {
  applySystemBarsAppearance('dark-bg', '#2874F0');
  syncNativeSafeAreaFallbacks();

  if (typeof window === 'undefined') {
    return () => {};
  }

  // Re-check shortly after mount in case Capacitor SystemBars injects CSS variables asynchronously
  const t1 = window.setTimeout(syncNativeSafeAreaFallbacks, 250);
  const t2 = window.setTimeout(syncNativeSafeAreaFallbacks, 900);

  const handleViewportChange = () => {
    syncNativeSafeAreaFallbacks();
  };

  window.addEventListener('resize', handleViewportChange, { passive: true });
  window.addEventListener('orientationchange', handleViewportChange, { passive: true });

  return () => {
    window.clearTimeout(t1);
    window.clearTimeout(t2);
    window.removeEventListener('resize', handleViewportChange);
    window.removeEventListener('orientationchange', handleViewportChange);
  };
}
