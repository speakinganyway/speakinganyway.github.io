// Обёртка над Telegram WebApp API с безопасными запасными вариантами для браузера.

export const WA = window.Telegram?.WebApp;
export const inTelegram = !!(WA && WA.initData);
const at = (v) => inTelegram && WA.isVersionAtLeast?.(v);

export function initTelegram() {
  if (!inTelegram) {
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    setTheme(dark ? 'dark' : 'light');
    return;
  }
  document.body.classList.add('tg');
  WA.ready();
  WA.expand();
  if (at('7.7')) WA.disableVerticalSwipes(); // чтобы свайп по шкале не закрывал приложение
  setTheme(WA.colorScheme);
  WA.onEvent('themeChanged', () => setTheme(WA.colorScheme));
}

function setTheme(scheme) {
  const dark = scheme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const bg = dark ? '#211a19' : '#fff5f0';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  if (inTelegram && at('6.1')) {
    try {
      WA.setHeaderColor(bg);
      WA.setBackgroundColor(bg);
      if (at('7.10')) WA.setBottomBarColor(dark ? '#2b2321' : '#ffffff');
    } catch { /* старые клиенты */ }
  }
}

export function haptic(kind = 'select') {
  if (!at('6.1')) return;
  const hf = WA.HapticFeedback;
  if (kind === 'select') hf.selectionChanged();
  else if (kind === 'success' || kind === 'error' || kind === 'warning') hf.notificationOccurred(kind);
  else hf.impactOccurred(kind); // light / medium / soft
}

// ───────────── главная кнопка ─────────────
// В Telegram — нативная MainButton: она живёт вне страницы и никогда не перекрывается клавиатурой.
// В браузере — обычная кнопка внизу экрана (создаёт сам экран).
let mainHandler = null;
export function mainButton({ text, onClick, visible = true, enabled = true, progress = false } = {}) {
  if (!inTelegram) return false;
  const mb = WA.MainButton;
  if (mainHandler) mb.offClick(mainHandler);
  mainHandler = null;
  if (!visible) {
    mb.hideProgress();
    mb.hide();
    return true;
  }
  const dark = WA.colorScheme === 'dark';
  mb.setParams({
    text,
    color: dark ? '#ffb4a3' : '#f6a593',
    text_color: dark ? '#2a1b1a' : '#3b2a2a',
    is_active: enabled,
    is_visible: true,
  });
  if (progress) mb.showProgress(false); else mb.hideProgress();
  mainHandler = () => onClick?.();
  mb.onClick(mainHandler);
  return true;
}
export function mainButtonProgress(on) {
  if (!inTelegram) return;
  if (on) WA.MainButton.showProgress(false); else WA.MainButton.hideProgress();
}

// ───────────── кнопка «назад» ─────────────
let backHandler = null;
export function backButton(onBack) {
  if (!inTelegram || !at('6.1')) return false;
  if (backHandler) WA.BackButton.offClick(backHandler);
  backHandler = null;
  if (!onBack) {
    WA.BackButton.hide();
    return true;
  }
  backHandler = onBack;
  WA.BackButton.onClick(backHandler);
  WA.BackButton.show();
  return true;
}

export function closingConfirmation(on) {
  if (!at('6.2')) return;
  if (on) WA.enableClosingConfirmation(); else WA.disableClosingConfirmation();
}

export function tgConfirm(text) {
  return new Promise((resolve) => {
    if (at('6.2')) WA.showConfirm(text, (ok) => resolve(!!ok));
    else resolve(window.confirm(text));
  });
}

export function openTgLink(url) {
  if (inTelegram) WA.openTelegramLink(url);
  else window.open(url, '_blank', 'noopener');
}
export function openLink(url) {
  if (inTelegram) WA.openLink(url);
  else window.open(url, '_blank', 'noopener');
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function startParam() {
  const url = new URL(location.href);
  return url.searchParams.get('screen') || WA?.initDataUnsafe?.start_param || '';
}
