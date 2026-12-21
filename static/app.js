// --- TELEGRAM USER IDENTITY & API INTERCEPTOR ---
function getTelegramUser() {
  // 1. Telegram WebApp Mini App environment (highest priority inside Telegram)
  try {
    const tgUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
    if (tgUser && tgUser.id) {
      const tgId = 'tg_' + String(tgUser.id);
      const fullName = tgUser.first_name 
        ? `${tgUser.first_name}${tgUser.last_name ? ' ' + tgUser.last_name : ''}`.trim() 
        : 'Атлет';
      try {
        localStorage.setItem('gym_tracker_explicit_tg_id', tgId);
        localStorage.setItem('gym_tracker_active_tg_id', tgId);
        localStorage.setItem('gym_tracker_tg_id', tgId);
        localStorage.setItem('gym_tracker_user_id', tgId);
        localStorage.setItem('gym_tracker_user_name', fullName);
      } catch (e) {}
      return { id: tgId, name: fullName };
    }
  } catch (e) {}

  // 1b. Server-signed session token (personal link from the bot) defines the user outside Telegram
  try {
    const tokenUid = userIdFromAuthToken(getAuthToken());
    if (tokenUid) {
      return { id: tokenUid, name: localStorage.getItem('gym_tracker_user_name') || 'Атлет' };
    }
  } catch (e) {}

  // Detect standalone PWA / iOS WebClip
  const isStandalone = (function() {
    try {
      return Boolean(
        window.navigator.standalone === true ||
        window.matchMedia('(display-mode: standalone)').matches ||
        document.referrer.includes('android-app://')
      );
    } catch (e) {
      return false;
    }
  })();

  // 2. Standalone PWA / WebClip mode:
  // In standalone mode, the home screen icon's launch URL is permanently frozen by iOS/Android SpringBoard.
  // Therefore, explicit account chosen by the user in localStorage MUST take absolute precedence over the static launch URL!
  if (isStandalone) {
    try {
      const explicitId = localStorage.getItem('gym_tracker_explicit_tg_id') ||
                         localStorage.getItem('gym_tracker_active_tg_id') ||
                         localStorage.getItem('gym_tracker_tg_id') ||
                         localStorage.getItem('gym_tracker_user_id');
      if (explicitId && explicitId !== 'default') {
        const cleanId = explicitId.startsWith('tg_') || explicitId.startsWith('u_') ? explicitId : 'tg_' + explicitId;
        const name = localStorage.getItem('gym_tracker_user_name') || 'Атлет';
        // Clean URL params if any leaked in from the static WebClip launch
        if (window.history && window.history.replaceState && window.location.search) {
          try {
            window.history.replaceState({}, document.title, window.location.pathname);
          } catch (e) {}
        }
        return { id: cleanId, name };
      }
    } catch (e) {}
  }

  // 3. Direct URL parameters: ?user_id=... or ?tg_id=...
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const paramId = urlParams.get('user_id') || urlParams.get('tg_id');
    if (paramId) {
      const cleanId = paramId.startsWith('tg_') || paramId.startsWith('u_') ? paramId : 'tg_' + paramId;
      const paramName = urlParams.get('user_name') || urlParams.get('tg_name') || localStorage.getItem('gym_tracker_user_name') || 'Атлет';

      // If in standalone mode and user already explicitly chose an account, don't let a stale launch URL override it
      const explicitId = localStorage.getItem('gym_tracker_explicit_tg_id');
      if (isStandalone && explicitId && explicitId !== cleanId) {
        return { id: explicitId, name: localStorage.getItem('gym_tracker_user_name') || 'Атлет' };
      }

      try {
        localStorage.setItem('gym_tracker_explicit_tg_id', cleanId);
        localStorage.setItem('gym_tracker_active_tg_id', cleanId);
        localStorage.setItem('gym_tracker_tg_id', cleanId);
        localStorage.setItem('gym_tracker_user_id', cleanId);
        localStorage.setItem('gym_tracker_user_name', paramName);

        // Immediately clean URL parameter from address bar so it doesn't get baked into future bookmarks or home screen shortcuts!
        if (window.history && window.history.replaceState) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch (e) {}

      return { id: cleanId, name: paramName };
    }
  } catch (e) {}

  // 4. Saved ID in localStorage on this device
  try {
    const savedId = localStorage.getItem('gym_tracker_explicit_tg_id') ||
                    localStorage.getItem('gym_tracker_active_tg_id') ||
                    localStorage.getItem('gym_tracker_tg_id') ||
                    localStorage.getItem('gym_tracker_user_id');
    if (savedId && savedId !== 'default') {
      const cleanId = savedId.startsWith('tg_') || savedId.startsWith('u_') ? savedId : 'tg_' + savedId;
      return {
        id: cleanId,
        name: localStorage.getItem('gym_tracker_user_name') || 'Атлет'
      };
    }
  } catch (e) {}

  // 5. Default fallback
  return { id: 'tg_591306946', name: 'DEBOOSTER' };
}

// --- AUTH: signed Telegram initData (inside Telegram) or server-issued session token (PWA / browser) ---
const AUTH_TOKEN_KEY = 'gym_tracker_auth_token';

function getAuthToken() {
  try { return localStorage.getItem(AUTH_TOKEN_KEY) || ''; } catch (e) { return ''; }
}

function setAuthToken(token) {
  try { if (token) localStorage.setItem(AUTH_TOKEN_KEY, token); } catch (e) {}
}

function userIdFromAuthToken(token) {
  const i = (token || '').lastIndexOf('.');
  return i > 0 ? token.slice(0, i) : '';
}

function getTelegramInitData() {
  try { return window.Telegram?.WebApp?.initData || ''; } catch (e) { return ''; }
}

function getPersonalAppUrl() {
  const token = getAuthToken();
  return window.location.origin + '/' + (token ? ('?auth=' + encodeURIComponent(token)) : '');
}

// Personal link from the bot: /?auth=<token>. Store it and bind this device to that user.
// The token deliberately stays in the address bar and in the manifest start_url: an iPhone home-screen
// app gets its own empty storage, so "Add to Home Screen" must capture a URL that still carries the token.
(function captureAuthTokenFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('auth');
    const uid = userIdFromAuthToken(urlToken);
    if (urlToken && uid) {
      setAuthToken(urlToken);
      localStorage.setItem('gym_tracker_explicit_tg_id', uid);
      localStorage.setItem('gym_tracker_active_tg_id', uid);
      localStorage.setItem('gym_tracker_tg_id', uid);
      localStorage.setItem('gym_tracker_user_id', uid);
    }
    if (getTelegramInitData()) return;
    const token = getAuthToken();
    if (!token) return;
    if (urlToken !== token && window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname + '?auth=' + encodeURIComponent(token));
    }
    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (manifestLink) manifestLink.setAttribute('href', '/manifest.json?auth=' + encodeURIComponent(token));
  } catch (e) {}
})();

let _authOverlayShown = false;
function showAuthRequiredOverlay() {
  if (_authOverlayShown || getTelegramInitData()) return;
  _authOverlayShown = true;
  try {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,16,19,0.97);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px;text-align:center;font-family:system-ui,sans-serif;';
    el.innerHTML = '<div style="font-size:44px;margin-bottom:16px">🔒</div>' +
      '<div style="font-size:20px;font-weight:700;margin-bottom:10px">Нужен вход через бота</div>' +
      '<div style="font-size:14px;color:#a1a1aa;max-width:320px;line-height:1.5">Откройте приложение кнопкой «Тренировки 💪» в Telegram-боте или нажмите /start в боте и откройте ссылку «В браузере (PWA)».</div>';
    document.body.appendChild(el);
  } catch (e) {}
}

// --- LOCAL NUTRITION STORAGE & PERSISTENCE HELPERS ---
function getStoredNutritionMeals(userId) {
  try {
    const raw = localStorage.getItem('gym_tracker_nutrition_meals_' + userId) ||
                localStorage.getItem('gym_tracker_nutrition_meals_backup') || '[]';
    return JSON.parse(raw) || [];
  } catch (e) {
    return [];
  }
}

function saveStoredNutritionMeals(userId, meals) {
  try {
    const json = JSON.stringify(meals || []);
    localStorage.setItem('gym_tracker_nutrition_meals_' + userId, json);
    localStorage.setItem('gym_tracker_nutrition_meals_backup', json);
  } catch (e) {}
}

function groupMealsIntoDays(meals) {
  const daysMap = {};
  (meals || []).forEach(m => {
    const d = m.date || (m.created_at ? m.created_at.substring(0, 10) : '2026-10-15');
    if (!daysMap[d]) {
      daysMap[d] = {
        date: d,
        calories: 0.0,
        protein: 0.0,
        fat: 0.0,
        carbs: 0.0,
        meals: []
      };
    }
    daysMap[d].calories = Math.round((daysMap[d].calories + (parseFloat(m.calories) || 0)) * 10) / 10;
    daysMap[d].protein = Math.round((daysMap[d].protein + (parseFloat(m.protein) || 0)) * 10) / 10;
    daysMap[d].fat = Math.round((daysMap[d].fat + (parseFloat(m.fat) || 0)) * 10) / 10;
    daysMap[d].carbs = Math.round((daysMap[d].carbs + (parseFloat(m.carbs) || 0)) * 10) / 10;
    daysMap[d].meals.push(m);
  });
  return Object.values(daysMap).sort((a, b) => b.date.localeCompare(a.date));
}

// --- BACKGROUND AUDIO KEEPALIVE & BODYWEIGHT HELPERS ---
let _bgAudioCtx = null;
let _bgAudioOsc = null;

function startBackgroundAudioKeepalive() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!_bgAudioCtx) {
      _bgAudioCtx = new AudioCtx();
    }
    if (_bgAudioCtx.state === 'suspended') {
      _bgAudioCtx.resume().catch(() => {});
    }
    if (!_bgAudioOsc) {
      _bgAudioOsc = _bgAudioCtx.createOscillator();
      const gainNode = _bgAudioCtx.createGain();
      gainNode.gain.value = 0.00001; // Inaudible, but keeps audio stream active in mobile background
      _bgAudioOsc.connect(gainNode);
      gainNode.connect(_bgAudioCtx.destination);
      _bgAudioOsc.start();
    }
  } catch (e) {}
}

function stopBackgroundAudioKeepalive() {
  try {
    if (_bgAudioOsc) {
      _bgAudioOsc.stop();
      _bgAudioOsc.disconnect();
      _bgAudioOsc = null;
    }
  } catch (e) {}
}

function isBodyweightExercise(name) {
  const n = (name || '').toLowerCase();
  return n.includes('брусь') || n.includes('подтягиван') || n.includes('турник') || n.includes('отжимания') || n.includes('висе');
}

const _origFetch = window.fetch;
window.fetch = function(input, init = {}) {
  init.headers = init.headers || {};
  const user = getTelegramUser();
  const initData = getTelegramInitData();
  const authToken = getAuthToken();
  if (init.headers instanceof Headers) {
    if (!init.headers.has('ngrok-skip-browser-warning')) {
      init.headers.append('ngrok-skip-browser-warning', 'true');
    }
    if (!init.headers.has('X-Telegram-User-Id') && !init.headers.has('x-telegram-user-id')) {
      init.headers.append('X-Telegram-User-Id', user.id);
    }
    if (!init.headers.has('X-Telegram-User-Name') && !init.headers.has('x-telegram-user-name')) {
      init.headers.append('X-Telegram-User-Name', encodeURIComponent(user.name || 'Атлет'));
    }
    if (initData && !init.headers.has('X-Telegram-Init-Data')) {
      init.headers.append('X-Telegram-Init-Data', initData);
    }
    if (authToken && !init.headers.has('X-Auth-Token')) {
      init.headers.append('X-Auth-Token', authToken);
    }
  } else {
    if (initData && !init.headers['X-Telegram-Init-Data']) {
      init.headers['X-Telegram-Init-Data'] = initData;
    }
    if (authToken && !init.headers['X-Auth-Token']) {
      init.headers['X-Auth-Token'] = authToken;
    }
    init.headers['ngrok-skip-browser-warning'] = 'true';
    if (!init.headers['X-Telegram-User-Id'] && !init.headers['x-telegram-user-id']) {
      init.headers['X-Telegram-User-Id'] = user.id;
    }
    if (!init.headers['X-Telegram-User-Name'] && !init.headers['x-telegram-user-name']) {
      init.headers['X-Telegram-User-Name'] = encodeURIComponent(user.name || 'Атлет');
    }
    // Defense: Sanitize any existing non-ASCII header values so fetch() never throws ByteString TypeError on iOS Safari
    for (const key of Object.keys(init.headers)) {
      if (typeof init.headers[key] === 'string' && /[^\x00-\x7F]/.test(init.headers[key])) {
        init.headers[key] = encodeURIComponent(init.headers[key]);
      }
    }
  }
  return _origFetch(input, init).then((res) => {
    if (res.status === 401) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (url.includes('/api/')) showAuthRequiredOverlay();
    }
    return res;
  });
};

// Inside Telegram: fetch a personal session token once, for the PWA link and the Apple Shortcuts webhook.
if (getTelegramInitData()) {
  window.fetch('/api/auth/token')
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { if (data && data.token) setAuthToken(data.token); })
    .catch(() => {});
}

const { useState, useEffect, useRef, useMemo, useCallback } = React;

// --- TELEGRAM WEBAPP & HAPTIC HELPERS ---
const tg = window.Telegram?.WebApp;
if (tg) {
  try {
    tg.ready();
    tg.expand();
    if (tg.enableClosingConfirmation) tg.enableClosingConfirmation();
    if (typeof tg.setHeaderColor === 'function') tg.setHeaderColor('#18191d');
    if (typeof tg.setBackgroundColor === 'function') tg.setBackgroundColor('#0f1013');
  } catch (e) {
    console.warn('Telegram init:', e);
  }
}

// --- AUDIO SESSION CONFIGURATION (MIX WITH BACKGROUND MUSIC) ---
// Configures WebKit/Safari AudioSession to 'ambient' so opening the app
// NEVER pauses user's background music (Spotify, Apple Music, etc.)
try {
  if (typeof navigator !== 'undefined' && 'audioSession' in navigator) {
    navigator.audioSession.type = 'ambient';
  }
} catch (e) {}

const triggerHaptic = (type = 'light') => {
  try {
    if (window.Telegram?.WebApp?.HapticFeedback) {
      const h = window.Telegram.WebApp.HapticFeedback;
      if (type === 'success' || type === 'warning' || type === 'error') {
        h.notificationOccurred(type);
      } else {
        h.impactOccurred(type);
      }
    }
  } catch (e) {}
};

// --- PWA ENVIRONMENT & STANDALONE HELPERS ---
const isStandalonePWA = () => {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || 
           window.navigator.standalone === true || 
           document.referrer.includes('android-app://');
  } catch (e) {
    return false;
  }
};

const isInsideTelegram = () => {
  try {
    return Boolean(window.Telegram?.WebApp?.initDataUnsafe?.user?.id || window.TelegramWebviewProxy);
  } catch (e) {
    return false;
  }
};

let deferredPwaInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPwaInstallPrompt = e;
  window.dispatchEvent(new CustomEvent('gym-pwa-install-ready'));
});

// --- NUMERIC INPUT SANITIZATION HELPER ---
// Solves mobile keypad leading zero quirks (e.g. '060' -> '60', '06' -> '6') 
// and allows empty fields while typing without snapping back to 0.
const cleanNumericInput = (val, isFloat = false) => {
  if (val === null || val === undefined) return '';
  let str = String(val).trim().replace(',', '.');
  if (str === '') return '';

  if (isFloat) {
    str = str.replace(/[^0-9.]/g, '');
    const parts = str.split('.');
    if (parts.length > 2) {
      str = parts[0] + '.' + parts.slice(1).join('');
    }
  } else {
    str = str.replace(/[^0-9]/g, '');
  }

  if (str.length > 1 && str.startsWith('0') && str[1] !== '.') {
    str = str.replace(/^0+/, '');
    if (str === '' || str.startsWith('.')) {
      str = '0' + str;
    }
  }

  return str;
};

// --- ICONS (SVG) ---
const Icons = {
  Home: ({ active }) => (
    <svg className="w-6 h-6" viewBox="0 0 24 24" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth={active ? "0" : "2"} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6h-6v6H4a1 1 0 01-1-1v-9.5z" />
    </svg>
  ),
  Dumbbell: () => (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10M8 5v14M16 5v14M20 7v10M8 12h8" />
    </svg>
  ),
  Chart: () => (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a2 2 0 01-2 2H6a2 2 0 01-2-2V4z" />
    </svg>
  ),
  History: () => (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  List: () => (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
    </svg>
  ),
  Plus: () => (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
    </svg>
  ),
  Trash: () => (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
    </svg>
  ),
  Check: () => (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
    </svg>
  ),
  Trophy: () => (
    <svg className="w-5 h-5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2 0h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" />
    </svg>
  ),
  User: () => (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
    </svg>
  ),
  Clock: () => (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  TrendingUp: () => (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
    </svg>
  ),
  Search: () => (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
    </svg>
  ),
  ChevronDown: () => (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
    </svg>
  ),
  Close: () => (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  ),
  Fire: () => (
    <svg className="w-4 h-4 text-amber-400" fill="currentColor" viewBox="0 0 20 20">
      <path fillRule="evenodd" d="M12.395 2.553a1 1 0 00-1.45-.385c-.345.23-.614.558-.822.88-.316.492-.474.966-.474 1.442 0 .54.19 1.05.51 1.48.243.327.42.705.42 1.145 0 .61-.39 1.155-.95 1.34a2.983 2.983 0 01-1.02.18c-1.32 0-2.45-.88-2.82-2.12-.13-.44-.45-.79-.89-.92a1 1 0 00-1.16.51c-.63 1.31-.95 2.68-.95 4.09 0 4.41 3.59 8 8 8s8-3.59 8-8c0-3.15-1.57-5.96-4.04-7.662z" clipRule="evenodd" />
    </svg>
  ),
  Next: () => (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  ),
  Play: ({ className = "w-4 h-4" }) => (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24">
      <path d="M8 5v14l11-7z" />
    </svg>
  )
};

// ==========================================
// ⚡ MODERN ATHLETIC WIDGETS (Fitbod & NTC Inspired)
// ==========================================

// 1. Athletic Readiness & Recovery Indicator (Fitbod / Whoop Style)
function AthleticReadinessWidget() {
  return (
    <div className="flex items-center space-x-1.5 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-xl shadow-sm">
      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
      <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 font-mono tracking-wider uppercase">
        ⚡ 96% Готов к нагрузке
      </span>
    </div>
  );
}

// 2. Athletic Muscle Focus & Recovery Widget
function AthleticMuscleFocusWidget() {
  return (
    <div className="w-full flex flex-col items-center justify-center p-1 text-center space-y-1.5">
      <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-emerald-500/20 to-teal-400/20 border border-emerald-500/30 flex items-center justify-center text-xl shadow-sm">
        💪
      </div>
      <div>
        <div className="text-[11px] font-black tracking-tight text-slate-800 dark:text-white uppercase">
          Силовой сплит
        </div>
        <div className="text-[9px] text-emerald-600 dark:text-emerald-400 font-bold font-mono">
          Анаболизм & Прогресс
        </div>
      </div>
    </div>
  );
}

// 3. Tactile Day/Night Rocker Switch
function NeuThemeToggle({ theme, onToggle }) {
  const isLight = theme === 'light';
  return (
    <button
      type="button"
      onClick={onToggle}
      className="neu-toggle relative w-14 h-7 rounded-full p-1 transition-all flex items-center justify-between px-1.5 cursor-pointer active:scale-95 shrink-0"
      title="Сменить тему (Тёмная / Светлая)"
    >
      <span className="text-[10px]">🌙</span>
      <span className="text-[10px]">☀️</span>
      <div 
        className={`absolute top-0.5 bottom-0.5 w-6 h-6 rounded-full bg-white dark:bg-slate-700 shadow-md transition-all duration-200 flex items-center justify-center text-[10px] ${
          isLight ? 'right-0.5' : 'left-0.5'
        }`}
      >
        {isLight ? '☀️' : '🌙'}
      </div>
    </button>
  );
}

// 4. Hero Athletic Clock & Session Header Card
function NeuHeaderCard({ theme, onToggleTheme, coachDayTitle, userProfile }) {
  const [timeStr, setTimeStr] = useState('');
  const [dateStr, setDateStr] = useState('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const h = String(now.getHours()).padStart(2, '0');
      const m = String(now.getMinutes()).padStart(2, '0');
      setTimeStr(`${h}:${m}`);

      const days = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
      const dName = days[now.getDay()];
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      setDateStr(`${dName} · ${day}/${month}`);
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const displayName = (userProfile && userProfile.name) || (typeof window !== 'undefined' && window.gymUser && window.gymUser.first_name) || 'Атлет';

  return (
    <div className="neu-flat rounded-3xl p-4 flex items-center justify-between relative overflow-hidden border border-white/10">
      {/* Greeting and date pill */}
      <div className="space-y-1 z-10">
        <div className="flex items-center space-x-1.5">
          <span className="text-xs">⚡</span>
          <span className="text-[10px] font-black uppercase tracking-wider text-[#22e584] font-mono">
            {dateStr || 'Сегодня'}
          </span>
        </div>
        <div className="text-lg font-black tracking-tight text-white">
          {displayName ? `Привет, ${displayName} 👋` : 'Привет, Атлет 👋'}
        </div>
        {coachDayTitle && (
          <div className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider pt-0.5 flex items-center space-x-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#22e584] animate-ping inline-block" />
            <span>{coachDayTitle}</span>
          </div>
        )}
      </div>

      {/* Clock & Readiness Tag */}
      <div className="flex flex-col items-end space-y-1.5 z-10">
        <div className="font-mono text-xl font-black tracking-tight text-white leading-none">
          {timeStr || '12:00'}
        </div>
        <AthleticReadinessWidget />
        <NeuThemeToggle theme={theme} onToggle={onToggleTheme} />
      </div>
    </div>
  );
}

// ==========================================
// ⚡ ATHLETIC GAMIFICATION & XP TIERS
// ==========================================
function getTierDetails(tier = 'Bronze') {
  const t = String(tier || 'Bronze').toLowerCase();
  if (t === 'diamond') {
    return {
      name: 'Diamond',
      label: 'Алмаз',
      icon: '💎',
      badgeBg: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30'
    };
  }
  if (t === 'platinum') {
    return {
      name: 'Platinum',
      label: 'Платина',
      icon: '⚡',
      badgeBg: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30'
    };
  }
  if (t === 'gold') {
    return {
      name: 'Gold',
      label: 'Золото',
      icon: '🥇',
      badgeBg: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
    };
  }
  if (t === 'silver') {
    return {
      name: 'Silver',
      label: 'Серебро',
      icon: '🥈',
      badgeBg: 'bg-slate-400/15 text-slate-600 dark:text-slate-300 border-slate-400/30'
    };
  }
  return {
    name: 'Bronze',
    label: 'Бронза',
    icon: '🥉',
    badgeBg: 'bg-amber-700/15 text-amber-700 dark:text-amber-500 border-amber-700/30'
  };
}

function GamificationInfoModal({ isOpen, onClose, profile }) {
  if (!isOpen) return null;

  const xp = profile?.xp || 0;
  const fitpoints = profile?.fitpoints || 0;
  const tier = profile?.tier || 'Bronze';
  const level = profile?.level || 1;
  const tierInfo = getTierDetails(tier);

  const tiersList = [
    { key: 'Bronze', label: 'Бронза', icon: '🥉', xpRange: '0 – 999 XP', perks: 'Базовый статус атлета' },
    { key: 'Silver', label: 'Серебро', icon: '🥈', xpRange: '1,000 – 3,499 XP', perks: 'Продвинутый уровень, расширенная аналитика' },
    { key: 'Gold', label: 'Золото', icon: '🥇', xpRange: '3,500 – 7,999 XP', perks: 'Мастер силовых программ' },
    { key: 'Platinum', label: 'Платина', icon: '⚡', xpRange: '8,000 – 19,999 XP', perks: 'Элитный атлет, максимальный престиж' },
    { key: 'Diamond', label: 'Алмаз', icon: '💎', xpRange: '20,000+ XP', perks: 'Легендарный статус' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div className="neu-flat rounded-3xl p-5 w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 border border-slate-200/50 dark:border-slate-700/50">
        <div className="flex items-center justify-between pb-2 border-b border-slate-200/40 dark:border-slate-700/40">
          <div className="flex items-center space-x-2">
            <span className="text-2xl">{tierInfo.icon}</span>
            <div>
              <h3 className="font-extrabold text-base text-slate-800 dark:text-white">
                Система Рангов и XP
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Ваш прогресс в зале конвертируется в очки и ранг
              </p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="w-8 h-8 rounded-full neu-btn flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white font-bold"
          >
            ✕
          </button>
        </div>

        {/* Current User Standing Card */}
        <div className="neu-inset rounded-2xl p-3.5 space-y-2 shadow-inner">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Ваш текущий статус</span>
            <span className={`text-xs font-black px-2.5 py-0.5 rounded-full border ${tierInfo.badgeBg}`}>
              {tierInfo.icon} {tierInfo.label} • Ур. {level}
            </span>
          </div>
          <div className="flex items-center justify-between font-mono text-sm pt-1">
            <span className="text-slate-500 text-xs">Общий опыт (XP):</span>
            <span className="font-black text-slate-800 dark:text-white">{xp} XP</span>
          </div>
          <div className="flex items-center justify-between font-mono text-sm">
            <span className="text-slate-500 text-xs">Баланс FitPoints:</span>
            <span className="font-black text-amber-500">{fitpoints} FP</span>
          </div>
        </div>

        {/* Rules: How to earn XP in Gym */}
        <div className="space-y-2">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Как начисляются очки (XP & FitPoints)
          </h4>
          <div className="grid grid-cols-1 gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <div className="neu-flat rounded-xl p-2.5 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span>🏋️‍♂️</span>
                <span className="font-medium">Завершенная тренировка</span>
              </div>
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">+100 XP / +50 FP</span>
            </div>
            <div className="neu-flat rounded-xl p-2.5 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span>🔢</span>
                <span className="font-medium">Каждый рабочий подход</span>
              </div>
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">+10 XP</span>
            </div>
            <div className="neu-flat rounded-xl p-2.5 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span>⚖️</span>
                <span className="font-medium">Каждые 1,000 кг объема</span>
              </div>
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">+15 XP / +5 FP</span>
            </div>
            <div className="neu-flat rounded-xl p-2.5 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span>🏆</span>
                <span className="font-medium">Новый личный рекорд (PR)</span>
              </div>
              <span className="font-mono font-bold text-amber-500">+25 XP / +10 FP</span>
            </div>
          </div>
        </div>

        {/* Loyalty Tiers Progression */}
        <div className="space-y-2">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Ступени Рангов
          </h4>
          <div className="space-y-1.5">
            {tiersList.map(t => {
              const isCurrent = t.key.toLowerCase() === tier.toLowerCase();
              return (
                <div 
                  key={t.key}
                  className={`rounded-2xl p-2.5 transition-all flex items-center justify-between text-xs ${
                    isCurrent 
                      ? 'neu-inset border-2 border-emerald-500/60 bg-emerald-500/10' 
                      : 'neu-flat'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <span className="text-lg">{t.icon}</span>
                    <div>
                      <div className="font-black text-slate-800 dark:text-white flex items-center space-x-1.5">
                        <span>{t.label}</span>
                        {isCurrent && (
                          <span className="text-[9px] bg-emerald-500 text-white font-bold px-1.5 py-0.2 rounded-full">
                            Ваш ранг
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">{t.perks}</div>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-slate-600 dark:text-slate-400 text-[11px]">
                    {t.xpRange}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <button
          onClick={onClose}
          className="w-full py-2.5 rounded-2xl neu-btn text-emerald-600 dark:text-emerald-400 font-black text-xs uppercase tracking-wider active:scale-95 transition"
        >
          Понятно, к тренировкам!
        </button>
      </div>
    </div>
  );
}

function NeuGamificationHUDCard({ profile, onOpenModal }) {
  const xp = profile?.xp || 0;
  const fitpoints = profile?.fitpoints || 0;
  const tier = profile?.tier || 'Bronze';
  const level = profile?.level || 1;
  const streak = profile?.streak_days || 0;
  const totalVolume = profile?.total_volume_kg || 0;
  const prCount = profile?.personal_records_count || 0;
  const totalWorkouts = profile?.total_workouts || 0;

  const currentLevelXp = profile?.xp_current_level || 0;
  const neededLevelXp = profile?.xp_needed_for_level || 150;
  const nextTier = profile?.next_tier || 'Silver';
  const toNextTier = profile?.xp_to_next_tier || 1000;

  const tierInfo = getTierDetails(tier);
  const nextTierInfo = getTierDetails(nextTier);

  const levelPercent = Math.min(100, Math.max(0, Math.round((currentLevelXp / (neededLevelXp || 1)) * 100)));
  const displayVolume = totalVolume >= 1000 ? `${(totalVolume / 1000).toFixed(1)} т` : `${Math.round(totalVolume)} кг`;

  return (
    <div 
      onClick={onOpenModal}
      className="neu-flat rounded-3xl p-4 cursor-pointer active:scale-[0.99] transition-all hover:shadow-lg relative overflow-hidden group border border-slate-200/50 dark:border-slate-700/50"
    >
      {/* Top row: Tier Badge, Level & FitPoints counter */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center space-x-2">
          <div className="w-10 h-10 rounded-2xl neu-inset flex items-center justify-center text-xl shadow-inner">
            {tierInfo.icon}
          </div>
          <div>
            <div className="flex items-center space-x-1.5">
              <span className={`text-xs font-black px-2 py-0.5 rounded-full border ${tierInfo.badgeBg}`}>
                {tierInfo.label}
              </span>
              <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 font-mono">
                Ур. {level}
              </span>
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              Ранг атлета • {xp} XP
            </div>
          </div>
        </div>

        <div className="neu-inset px-3 py-1.5 rounded-2xl flex items-center space-x-1.5 shadow-inner">
          <span className="text-amber-500 text-sm">⚡</span>
          <div className="text-right">
            <div className="text-xs font-black font-mono text-slate-800 dark:text-slate-100 leading-none">
              {fitpoints}
            </div>
            <div className="text-[8px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-bold">
              FitPoints
            </div>
          </div>
        </div>
      </div>

      {/* Level XP Progress Bar (Strava Athletic Orange) */}
      <div className="space-y-1.5 mb-3">
        <div className="flex justify-between items-center text-[10px] font-bold">
          <span className="text-slate-600 dark:text-slate-400">Прогресс до Уровня {level + 1}</span>
          <span className="text-[#fc4c02] font-mono font-black">{currentLevelXp} / {neededLevelXp} XP ({levelPercent}%)</span>
        </div>
        <div className="w-full h-2 rounded-full neu-inset overflow-hidden p-0.5">
          <div 
            className="h-full rounded-full bg-gradient-to-r from-[#fc4c02] to-[#ff7a45] transition-all duration-500 shadow-sm"
            style={{ width: `${levelPercent}%` }}
          />
        </div>
      </div>

      {/* 4-Stat Metric Strip (Strava Athletic Overview) */}
      <div className="grid grid-cols-4 gap-2 pt-1 border-t border-slate-200/40 dark:border-white/5">
        <div className="neu-inset rounded-xl py-2 px-1 text-center">
          <div className="text-[12px] font-black font-mono text-slate-800 dark:text-white">
            {displayVolume}
          </div>
          <div className="text-[8px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-0.5">
            Тоннаж
          </div>
        </div>
        <div className="neu-inset rounded-xl py-2 px-1 text-center">
          <div className="text-[12px] font-black font-mono text-[#fc4c02]">
            {prCount}
          </div>
          <div className="text-[8px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-0.5">
            Рекордов
          </div>
        </div>
        <div className="neu-inset rounded-xl py-2 px-1 text-center">
          <div className="text-[12px] font-black font-mono text-emerald-600 dark:text-emerald-400">
            {streak}
          </div>
          <div className="text-[8px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-0.5">
            Серия (нед)
          </div>
        </div>
        <div className="neu-inset rounded-xl py-2 px-1 text-center">
          <div className="text-[12px] font-black font-mono text-sky-600 dark:text-sky-400">
            {totalWorkouts}
          </div>
          <div className="text-[8px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-0.5">
            Сессий
          </div>
        </div>
      </div>

      {/* Next Tier Milestone footer */}
      {nextTier && toNextTier > 0 && (
        <div className="mt-2.5 flex items-center justify-between text-[10px] text-slate-600 dark:text-slate-400 font-bold bg-slate-100/50 dark:bg-slate-800/40 rounded-xl px-2.5 py-1">
          <span className="flex items-center space-x-1">
            <span>🎯</span>
            <span>До ранга «{nextTierInfo.label}»:</span>
          </span>
          <span className="text-slate-800 dark:text-slate-200 font-mono font-black">
            +{toNextTier} XP
          </span>
        </div>
      )}
    </div>
  );
}

function WorkoutFinishCelebrationModal({ isOpen, onClose, finishResult }) {
  if (!isOpen || !finishResult) return null;

  const xpEarned = finishResult.xp_earned || 0;
  const fpEarned = finishResult.fitpoints_earned || 0;
  const newPrs = finishResult.new_prs || [];
  const userGam = finishResult.user_gamification || {};
  const totalSets = finishResult.total_sets || 0;
  const totalVolume = Math.round(finishResult.total_volume || 0);

  const tierInfo = getTierDetails(userGam.tier || 'Bronze');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-md animate-fade-in">
      <div className="neu-flat rounded-3xl p-6 w-full max-w-md space-y-4 border border-slate-200/50 dark:border-slate-700/50 text-center">
        {/* Celebration Header */}
        <div className="space-y-1">
          <div className="text-5xl animate-bounce">🎉</div>
          <h2 className="text-xl font-black text-slate-800 dark:text-white">
            Тренировка завершена!
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Отличная силовая сессия сохранена в ваш архив
          </p>
        </div>

        {/* XP & FitPoints Banner */}
        <div className="grid grid-cols-2 gap-3 py-1">
          <div className="neu-inset rounded-2xl p-3 flex flex-col items-center justify-center shadow-inner">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Опыт
            </span>
            <div className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
              +{xpEarned} XP
            </div>
          </div>
          <div className="neu-inset rounded-2xl p-3 flex flex-col items-center justify-center shadow-inner">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Баллы
            </span>
            <div className="text-2xl font-black font-mono text-amber-500 mt-0.5">
              +{fpEarned} FP
            </div>
          </div>
        </div>

        {/* New PRs Broken (if any) */}
        {newPrs.length > 0 && (
          <div className="space-y-2 text-left bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3">
            <div className="flex items-center space-x-1.5 text-xs font-black text-amber-700 dark:text-amber-400">
              <span>🏆</span>
              <span>НОВЫЙ ЛИЧНЫЙ РЕКОРД (PR)!</span>
            </div>
            <div className="space-y-1">
              {newPrs.map((pr, idx) => (
                <div key={idx} className="flex justify-between items-center text-xs">
                  <span className="font-bold text-slate-800 dark:text-white">{pr.exercise_name}</span>
                  <span className="font-mono font-black text-amber-600 dark:text-amber-400">
                    {pr.weight} кг {pr.previous_weight > 0 ? `(+${pr.delta} кг)` : '🎉'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Current Rank Status after update */}
        <div className="neu-inset rounded-2xl p-3 flex items-center justify-between text-xs shadow-inner">
          <div className="flex items-center space-x-2 text-left">
            <span className="text-2xl">{tierInfo.icon}</span>
            <div>
              <div className="font-extrabold text-slate-800 dark:text-white">
                {tierInfo.label} • Уровень {userGam.level || 1}
              </div>
              <div className="text-[10px] text-slate-500 font-mono">
                Всего: {userGam.xp || 0} XP
              </div>
            </div>
          </div>
          <div className="text-right font-mono text-xs">
            <div className="font-black text-slate-800 dark:text-slate-200">{totalVolume} кг</div>
            <div className="text-[10px] text-slate-500">{totalSets} подходов</div>
          </div>
        </div>

        {/* Bottom CTA */}
        <button
          onClick={onClose}
          className="w-full py-3 rounded-2xl neu-btn bg-emerald-500 text-slate-900 dark:text-white font-black text-sm uppercase tracking-wider active:scale-95 transition shadow-lg"
        >
          Супер, продолжить ➔
        </button>
      </div>
    </div>
  );
}

// ==========================================
// 📅 DATE & TIME FORMATTING UTILITIES
// ==========================================
const parseSafeDate = (val) => {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'number') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'string') {
    const clean = val.trim();
    if (/Z|[+-]\d{2}:?\d{2}$/i.test(clean)) {
      const d = new Date(clean);
      if (!isNaN(d.getTime())) return d;
    }
    const match = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (match) {
      const year = parseInt(match[1], 10);
      const month = parseInt(match[2], 10) - 1;
      const day = parseInt(match[3], 10);
      const hours = match[4] ? parseInt(match[4], 10) : 0;
      const minutes = match[5] ? parseInt(match[5], 10) : 0;
      const seconds = match[6] ? parseInt(match[6], 10) : 0;
      return new Date(year, month, day, hours, minutes, seconds);
    }
    const d = new Date(clean.replace(' ', 'T'));
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
};

const formatDate = (dateStr) => {
  const d = parseSafeDate(dateStr);
  if (!d) return '';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
};

const getPluralWorkouts = (n) => {
  const abs = Math.abs(n) % 100;
  const rem = abs % 10;
  if (abs > 10 && abs < 20) return 'тренировок';
  if (rem > 1 && rem < 5) return 'тренировки';
  if (rem === 1) return 'тренировка';
  return 'тренировок';
};

const getPluralWeeks = (n) => {
  const abs = Math.abs(n) % 100;
  const rem = abs % 10;
  if (abs > 10 && abs < 20) return 'недель';
  if (rem > 1 && rem < 5) return 'недели';
  if (rem === 1) return 'неделя';
  return 'недель';
};

const getISOWeekKey = (dateVal) => {
  const d = parseSafeDate(dateVal);
  if (!d) return null;
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayNr = (target.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const isoYear = target.getFullYear();
  const firstThursday = new Date(isoYear, 0, 4);
  const ftDayNr = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - ftDayNr + 3);
  const weekDiff = target.getTime() - firstThursday.getTime();
  const weekNr = 1 + Math.round(weekDiff / (7 * 24 * 60 * 60 * 1000));
  return `${isoYear}-W${String(weekNr).padStart(2, '0')}`;
};

const formatTime = (seconds) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

// ==========================================
// 💧 ATHLETIC LIQUID WATER WIDGET (SMOOTH FLUID FILLING)
// ==========================================
function AthleticLiquidWaterWidget({ userProfile }) {
  const today = useMemo(() => new Date().toISOString().split('T')[0], []);
  const [waterMl, setWaterMl] = useState(() => {
    try {
      const savedMl = localStorage.getItem('gym_tracker_water_ml_' + today);
      if (savedMl !== null) return parseInt(savedMl, 10);
      const savedCups = localStorage.getItem('gym_tracker_water_' + today);
      if (savedCups !== null) return parseInt(savedCups, 10) * 250;
      return 0;
    } catch (e) {
      return 0;
    }
  });

  const weight = parseFloat(userProfile?.weight || 78);
  const targetMl = useMemo(() => {
    return Math.max(2000, Math.round((weight * 35) / 250) * 250);
  }, [weight]);

  const progressPct = Math.min(100, Math.round((waterMl / targetMl) * 100));
  const isGoalReached = waterMl >= targetMl;

  const updateWater = (deltaMl) => {
    triggerHaptic('light');
    setWaterMl(prev => {
      const next = Math.max(0, Math.min(6000, prev + deltaMl));
      try {
        localStorage.setItem('gym_tracker_water_ml_' + today, String(next));
        localStorage.setItem('gym_tracker_water_' + today, String(Math.round(next / 250)));
      } catch (e) {}
      return next;
    });
  };

  const resetWater = () => {
    triggerHaptic('medium');
    setWaterMl(0);
    try {
      localStorage.setItem('gym_tracker_water_ml_' + today, '0');
      localStorage.setItem('gym_tracker_water_' + today, '0');
    } catch (e) {}
  };

  return (
    <div className="neu-flat border border-cyan-500/20 hover:border-cyan-500/40 rounded-3xl p-3 flex flex-col justify-between items-center text-center relative overflow-hidden shadow-xl select-none group transition-all h-full">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-1 z-10">
        <div className="flex items-center space-x-1.5">
          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
          <span className="text-[10px] font-black uppercase tracking-wider text-cyan-500 dark:text-cyan-400 font-mono">
            Вода
          </span>
        </div>
        <span className="text-[9.5px] font-mono font-bold text-slate-500 dark:text-zinc-400">
          Цель: {targetMl} мл
        </span>
      </div>

      {/* Stylized Shaker / Bottle with Smooth Liquid Filling */}
      <div 
        onClick={() => updateWater(250)}
        className="w-full max-w-[110px] h-36 rounded-2xl bg-cyan-950/20 dark:bg-[#0b121c]/90 border-2 border-cyan-400/40 relative overflow-hidden shadow-[inset_0_2px_12px_rgba(0,0,0,0.3)] dark:shadow-[inset_0_2px_12px_rgba(0,0,0,0.8)] cursor-pointer active:scale-[0.97] transition-all flex flex-col justify-end group my-1 neu-liquid-text"
        title="Нажмите на бутылку, чтобы добавить +250 мл"
      >
        {/* Measurement tick marks on right edge */}
        <div className="absolute top-2 right-1.5 bottom-2 flex flex-col justify-between items-end pointer-events-none z-20 text-[7.5px] font-mono font-bold text-cyan-200/50">
          <span>{targetMl}</span>
          <span>{Math.round(targetMl * 0.75)}</span>
          <span>{Math.round(targetMl * 0.5)}</span>
          <span>{Math.round(targetMl * 0.25)}</span>
        </div>

        {/* The Liquid Layer that fills smoothly */}
        <div 
          className="absolute bottom-0 left-0 right-0 pointer-events-none transition-all duration-700 ease-out"
          style={{
            height: `${Math.min(100, Math.max(waterMl > 0 ? 10 : 0, progressPct))}%`,
            background: 'linear-gradient(180deg, #38bdf8 0%, #0284c7 45%, #0369a1 100%)',
            boxShadow: '0 0 20px rgba(56,189,248,0.45)'
          }}
        >
          {/* Continuous Animated Wave at top */}
          {waterMl > 0 && (
            <div className="absolute -top-2.5 left-0 right-0 h-3 overflow-hidden pointer-events-none opacity-90">
              <svg 
                className="w-[200%] h-full text-[#38bdf8] fill-current animate-liquid-wave"
                viewBox="0 0 1200 120" 
                preserveAspectRatio="none"
              >
                <path d="M0,0 C150,90 350,-40 500,50 C650,140 900,10 1200,40 L1200,120 L0,120 Z" />
              </svg>
            </div>
          )}

          {/* Rising bubbles */}
          {waterMl > 0 && (
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              <span className="w-1.5 h-1.5 rounded-full bg-white/40 absolute left-[25%] bottom-1 bubble-float-1" />
              <span className="w-2 h-2 rounded-full bg-white/30 absolute left-[65%] bottom-1 bubble-float-2" />
              <span className="w-1 h-1 rounded-full bg-white/50 absolute left-[45%] bottom-1 bubble-float-3" />
            </div>
          )}
        </div>

        {/* Center volume overlay */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-10 px-1">
          <span className="text-lg font-black font-mono text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
            {waterMl}
          </span>
          <span className="text-[8.5px] font-mono font-bold text-cyan-200 uppercase tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            мл · {progressPct}%
          </span>
          {isGoalReached && (
            <span className="text-[8px] font-black bg-emerald-500 text-gym-950 px-1.5 py-0.2 rounded-full uppercase tracking-tighter shadow mt-0.5 animate-bounce">
              ✓ Закрыто
            </span>
          )}
        </div>
      </div>

      {/* Quick Increment Controls */}
      <div className="w-full pt-1 z-10 flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); updateWater(-250); }}
          className="w-7 h-7 rounded-xl bg-slate-200/80 hover:bg-slate-300 dark:bg-white/5 dark:hover:bg-white/10 text-slate-700 dark:text-zinc-400 dark:hover:text-white flex items-center justify-center font-black text-xs border border-slate-300 dark:border-white/10 active:scale-90 transition shrink-0 cursor-pointer"
          title="-250 мл"
        >
          –
        </button>

        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); updateWater(250); }}
          className="flex-1 py-1.5 px-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-700 dark:text-cyan-300 font-mono font-black text-[11px] active:scale-95 transition shadow-sm flex items-center justify-center space-x-1 cursor-pointer"
          title="+250 мл"
        >
          <span>💧</span>
          <span>+250</span>
        </button>

        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); updateWater(500); }}
          className="py-1.5 px-2 rounded-xl bg-slate-200/80 hover:bg-slate-300 dark:bg-white/5 dark:hover:bg-white/10 border border-slate-300 dark:border-white/10 text-slate-700 dark:text-zinc-300 font-mono font-bold text-[10px] active:scale-95 transition shrink-0 cursor-pointer"
          title="+500 мл (шейкер)"
        >
          +500
        </button>
      </div>
    </div>
  );
}

// ==========================================
// 🥗 ATHLETIC NUTRITION & KBJU WIDGET
// ==========================================
function calculateClientDailyMacroTargets(profile) {
  const weight = parseFloat(profile?.weight || 80.0);
  const height = parseFloat(profile?.height || 186.0);
  const age = parseInt(profile?.age || 26, 10);
  const gender = profile?.gender || 'male';
  const goal = profile?.fitness_goal || 'hypertrophy';

  let bmr;
  if (gender === 'female') {
    bmr = 10 * weight + 6.25 * height - 5 * age - 161;
  } else {
    bmr = 10 * weight + 6.25 * height - 5 * age + 5;
  }

  const tdee = bmr * 1.45;
  let targetKcal, targetProtein, targetFat;

  if (goal === 'fat_loss') {
    targetKcal = Math.round(Math.max(1400.0, tdee - 450.0));
    targetProtein = Math.round(weight * 2.2 * 10) / 10;
    targetFat = Math.round(weight * 0.8 * 10) / 10;
  } else if (goal === 'strength') {
    targetKcal = Math.round(tdee + 200.0);
    targetProtein = Math.round(weight * 1.9 * 10) / 10;
    targetFat = Math.round(weight * 1.0 * 10) / 10;
  } else {
    // hypertrophy (+350 kcal)
    targetKcal = Math.round(tdee + 350.0);
    targetProtein = Math.round(weight * 2.0 * 10) / 10;
    targetFat = Math.round(weight * 1.0 * 10) / 10;
  }

  const targetCarbs = Math.round(Math.max(50.0, (targetKcal - (targetProtein * 4.0 + targetFat * 9.0)) / 4.0) * 10) / 10;
  const targetWaterMl = Math.max(2000, Math.round((weight * 35) / 250) * 250);

  return {
    target_calories: targetKcal,
    target_protein: targetProtein,
    target_fat: targetFat,
    target_carbs: targetCarbs,
    target_water_ml: targetWaterMl
  };
}

function AthleticNutritionWidget({ userProfile, onOpenScanner, refreshTrigger }) {
  const [nutrition, setNutrition] = useState(() => {
    const targets = calculateClientDailyMacroTargets(userProfile);
    return {
      targets: targets,
      consumed: { calories: 0, protein: 0, fat: 0, carbs: 0 },
      meals: []
    };
  });

  const loadNutrition = async () => {
    try {
      const u = getTelegramUser();
      const uId = u?.id || 'default';
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      
      const localAllMeals = getStoredNutritionMeals(uId);
      const localTodayMeals = localAllMeals.filter(m => (m.date || '').substring(0, 10) === todayStr);

      const res = await fetch('/api/nutrition/today', {
        headers: { 'x-telegram-user-id': uId }
      });
      if (res.ok) {
        const data = await res.json();
        const serverMeals = data.meals || [];
        
        // If server is missing meals that exist locally (e.g. after a redeploy/restart), auto-sync!
        if (localTodayMeals.length > serverMeals.length) {
          fetch('/api/nutrition/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-telegram-user-id': uId
            },
            body: JSON.stringify({ meals: localAllMeals })
          }).then(r => r.ok ? r.json() : null).then(syncData => {
            if (syncData && syncData.days) {
              const todayDay = syncData.days.find(d => d.date === todayStr);
              if (todayDay) {
                setNutrition(prev => ({
                  ...prev,
                  consumed: {
                    calories: todayDay.calories,
                    protein: todayDay.protein,
                    fat: todayDay.fat,
                    carbs: todayDay.carbs
                  },
                  meals: todayDay.meals
                }));
              }
            }
          }).catch(() => {});
        } else if (serverMeals.length > 0) {
          // Merge server meals into local storage
          const merged = [...localAllMeals];
          serverMeals.forEach(sm => {
            if (!merged.some(lm => lm.id === sm.id || (lm.date === sm.date && lm.meal_name === sm.meal_name && Math.round(lm.calories) === Math.round(sm.calories)))) {
              merged.push(sm);
            }
          });
          saveStoredNutritionMeals(uId, merged);
        }
        
        setNutrition(data);
      } else if (localTodayMeals.length > 0) {
        // Fallback to local storage if offline/server rebooting
        const cal = Math.round(localTodayMeals.reduce((s, m) => s + (parseFloat(m.calories) || 0), 0) * 10) / 10;
        const p = Math.round(localTodayMeals.reduce((s, m) => s + (parseFloat(m.protein) || 0), 0) * 10) / 10;
        const f = Math.round(localTodayMeals.reduce((s, m) => s + (parseFloat(m.fat) || 0), 0) * 10) / 10;
        const c = Math.round(localTodayMeals.reduce((s, m) => s + (parseFloat(m.carbs) || 0), 0) * 10) / 10;
        setNutrition(prev => ({
          ...prev,
          targets: prev.targets || calculateClientDailyMacroTargets(userProfile),
          consumed: { calories: cal, protein: p, fat: f, carbs: c },
          meals: localTodayMeals
        }));
      }
    } catch (e) {
      console.warn('Nutrition load warning:', e);
    }
  };

  useEffect(() => {
    loadNutrition();
  }, [refreshTrigger, userProfile?.weight, userProfile?.height, userProfile?.age, userProfile?.fitness_goal]);

  useEffect(() => {
    if (userProfile) {
      setNutrition(prev => ({
        ...prev,
        targets: prev?.targets?.target_calories ? prev.targets : calculateClientDailyMacroTargets(userProfile)
      }));
    }
  }, [userProfile?.weight, userProfile?.height, userProfile?.age, userProfile?.fitness_goal]);

  const fallbackTargets = useMemo(() => calculateClientDailyMacroTargets(userProfile), [userProfile?.weight, userProfile?.height, userProfile?.age, userProfile?.fitness_goal]);
  const targets = (nutrition && nutrition.targets && nutrition.targets.target_calories) ? nutrition.targets : fallbackTargets;
  const consumed = nutrition.consumed || { calories: 0, protein: 0, fat: 0, carbs: 0 };
  const calPct = Math.min(100, Math.round((consumed.calories / targets.target_calories) * 100));
  const remainingKcal = Math.max(0, targets.target_calories - consumed.calories);

  return (
    <div 
      onClick={() => {
        triggerHaptic('light');
        if (typeof onOpenScanner === 'function') onOpenScanner();
      }}
      className="neu-flat border border-emerald-500/20 hover:border-emerald-500/40 rounded-3xl p-3 flex flex-col justify-between shadow-xl select-none transition-all h-full relative overflow-hidden group cursor-pointer"
    >
      {/* Top Header */}
      <div>
        <div className="flex items-center justify-between pb-1">
          <div className="flex items-center space-x-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-500 dark:text-emerald-400 font-mono">
              КБЖУ дня
            </span>
          </div>
          <span className="text-[9.5px] font-mono font-bold text-slate-500 dark:text-zinc-400">
            {nutrition.meals?.length || 0} приемов
          </span>
        </div>

        {/* Calories Progress Bar */}
        <div className="mt-1">
          <div className="flex items-baseline justify-between">
            <span className="text-base font-black font-mono text-slate-800 dark:text-white">
              {Math.round(consumed.calories)}
              <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-normal"> / {targets.target_calories} ккал</span>
            </span>
            <span className="text-[10px] font-mono font-bold text-[#fc4c02]">
              {calPct}%
            </span>
          </div>
          <div className="w-full bg-slate-200 dark:bg-black/50 h-1.5 rounded-full overflow-hidden border border-black/5 dark:border-white/5 mt-1">
            <div 
              className="bg-[#fc4c02] h-full rounded-full transition-all duration-500"
              style={{ width: `${calPct}%` }}
            />
          </div>
          <div className="text-[8.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
            Осталось: <strong className="text-slate-700 dark:text-zinc-200 font-mono">{remainingKcal}</strong> ккал
          </div>
        </div>

        {/* 3 Macro Lines (Б / Ж / У) */}
        <div className="mt-2 space-y-1.5 neu-inset rounded-xl p-2">
          {/* Protein */}
          <div>
            <div className="flex items-center justify-between text-[9px] font-mono">
              <span className="font-bold text-emerald-500 dark:text-emerald-400 flex items-center space-x-1">
                <span>🥩</span>
                <span>Белки</span>
              </span>
              <span className="text-slate-700 dark:text-zinc-300 font-bold">{Math.round(consumed.protein)}/{targets.target_protein}г</span>
            </div>
            <div className="w-full bg-slate-300/70 dark:bg-black/40 h-1 rounded-full overflow-hidden mt-0.5">
              <div 
                className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, Math.round((consumed.protein / targets.target_protein) * 100))}%` }}
              />
            </div>
          </div>

          {/* Fat */}
          <div>
            <div className="flex items-center justify-between text-[9px] font-mono">
              <span className="font-bold text-amber-500 dark:text-amber-400 flex items-center space-x-1">
                <span>🥑</span>
                <span>Жиры</span>
              </span>
              <span className="text-slate-700 dark:text-zinc-300 font-bold">{Math.round(consumed.fat)}/{targets.target_fat}г</span>
            </div>
            <div className="w-full bg-slate-300/70 dark:bg-black/40 h-1 rounded-full overflow-hidden mt-0.5">
              <div 
                className="bg-amber-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, Math.round((consumed.fat / targets.target_fat) * 100))}%` }}
              />
            </div>
          </div>

          {/* Carbs */}
          <div>
            <div className="flex items-center justify-between text-[9px] font-mono">
              <span className="font-bold text-sky-500 dark:text-sky-400 flex items-center space-x-1">
                <span>🍚</span>
                <span>Углеводы</span>
              </span>
              <span className="text-slate-700 dark:text-zinc-300 font-bold">{Math.round(consumed.carbs)}/{targets.target_carbs}г</span>
            </div>
            <div className="w-full bg-slate-300/70 dark:bg-black/40 h-1 rounded-full overflow-hidden mt-0.5">
              <div 
                className="bg-sky-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, Math.round((consumed.carbs / targets.target_carbs) * 100))}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Primary Action Buttons: Manual & Photo */}
      <div className="grid grid-cols-2 gap-1.5 mt-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('light');
            if (typeof onOpenScanner === 'function') onOpenScanner('manual');
          }}
          className="py-2 px-2 rounded-xl bg-slate-200/80 hover:bg-slate-300 dark:bg-[#1e2025] dark:hover:bg-[#272a31] text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-black text-xs flex items-center justify-center space-x-1 active:scale-95 transition cursor-pointer"
        >
          <span>✍️</span>
          <span>Вручную</span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('light');
            if (typeof onOpenScanner === 'function') onOpenScanner('photo');
          }}
          className="py-2 px-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-black text-xs shadow-md shadow-emerald-500/25 flex items-center justify-center space-x-1 active:scale-95 transition cursor-pointer"
        >
          <span>📸</span>
          <span>По фото</span>
        </button>
      </div>
    </div>
  );
}

// ==========================================
// ✏️ EDIT MEAL MODAL (Порции, КБЖУ, Состав)
// ==========================================
function EditMealModal({ meal, isOpen, onClose, onSave, onDelete }) {
  if (!isOpen || !meal) return null;

  const initialGrams = parseFloat(meal.portion_grams) || 100;
  const initialKcal = parseFloat(meal.calories) || 0;
  const initialProt = parseFloat(meal.protein) || 0;
  const initialFat = parseFloat(meal.fat) || 0;
  const initialCarbs = parseFloat(meal.carbs) || 0;

  const [mealName, setMealName] = useState(meal.meal_name || '');
  const [portionGrams, setPortionGrams] = useState(initialGrams);
  const [calories, setCalories] = useState(String(Math.round(initialKcal)));
  const [protein, setProtein] = useState(String(initialProt));
  const [fat, setFat] = useState(String(initialFat));
  const [carbs, setCarbs] = useState(String(initialCarbs));
  
  const [ingredients, setIngredients] = useState(() => {
    if (Array.isArray(meal.ingredients)) {
      return meal.ingredients.map(ing => (typeof ing === 'string' ? { name: ing } : ing)).filter(Boolean);
    }
    return [];
  });
  const [newIngName, setNewIngName] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleGramsChange = (newG) => {
    const parsed = parseFloat(newG);
    const g = isNaN(parsed) ? 0 : Math.max(0, Math.round(parsed));
    setPortionGrams(g);

    if (initialGrams > 0) {
      const mult = g / initialGrams;
      setCalories(String(Math.round(initialKcal * mult)));
      setProtein(String(Math.round(initialProt * mult * 10) / 10));
      setFat(String(Math.round(initialFat * mult * 10) / 10));
      setCarbs(String(Math.round(initialCarbs * mult * 10) / 10));
    }
  };

  const handleAddPortion = () => {
    triggerHaptic('light');
    const baseServing = initialGrams > 0 ? initialGrams : 100;
    const current = parseFloat(portionGrams) || 0;
    handleGramsChange(current + baseServing);
  };

  const handleMultiplyPortion = (multFactor) => {
    triggerHaptic('light');
    const current = parseFloat(portionGrams) || initialGrams;
    handleGramsChange(current * multFactor);
  };

  const handleAdjustGrams = (delta) => {
    triggerHaptic('light');
    const current = parseFloat(portionGrams) || 0;
    handleGramsChange(Math.max(0, current + delta));
  };

  const handleAddIngredient = (e) => {
    if (e) e.preventDefault();
    const name = newIngName.trim();
    if (!name) return;
    triggerHaptic('light');
    setIngredients(prev => [...prev, { name }]);
    setNewIngName('');
  };

  const handleRemoveIngredient = (idx) => {
    triggerHaptic('light');
    setIngredients(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!mealName.trim()) {
      alert('Укажите название блюда');
      return;
    }
    setIsSaving(true);
    triggerHaptic('success');
    try {
      await onSave({
        id: meal.id,
        meal_name: mealName.trim(),
        portion_grams: parseFloat(portionGrams) || 0,
        calories: parseFloat(calories) || 0,
        protein: parseFloat(protein) || 0,
        fat: parseFloat(fat) || 0,
        carbs: parseFloat(carbs) || 0,
        ingredients: ingredients
      });
      onClose();
    } catch (err) {
      alert('Ошибка при сохранении: ' + (err.message || 'Сбой соединения'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Удалить эту запись приема пищи?')) return;
    setIsDeleting(true);
    triggerHaptic('warning');
    try {
      await onDelete(meal.id);
      onClose();
    } finally {
      setIsDeleting(false);
    }
  };

  const modalContent = (
    <div 
      className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-md flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div 
        className="w-full max-w-lg bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-[var(--neu-border-subtle)] flex items-center justify-between bg-[var(--neu-inset-bg)]">
          <div className="flex items-center space-x-2">
            <span className="text-xl">✏️</span>
            <div>
              <h3 className="text-sm font-black text-slate-800 dark:text-white leading-tight">Редактирование блюда</h3>
              <p className="text-[10.5px] text-slate-500 dark:text-zinc-400">Измените вес порции, КБЖУ или состав ингредиентов</p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[var(--neu-surface)] text-slate-400 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-white flex items-center justify-center transition active:scale-95"
          >
            ✕
          </button>
        </div>

        {/* Content */}
        <div className="overflow-y-auto p-4 space-y-4 flex-1">
          {/* 1. Dish Name */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider block">
              Название блюда
            </label>
            <input 
              type="text"
              value={mealName}
              onChange={(e) => setMealName(e.target.value)}
              className="w-full bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl px-3.5 py-2.5 text-sm font-black text-slate-800 dark:text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* 2. Portion & Grams */}
          <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[10.5px] font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wide">
                ⚖️ Вес порции (грамм)
              </label>
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono font-bold">
                Базовый вес: {initialGrams}г
              </span>
            </div>

            {/* Stepper */}
            <div className="flex items-center justify-between bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-xl p-1.5">
              <button
                type="button"
                onClick={() => handleAdjustGrams(-50)}
                className="w-9 h-9 rounded-lg bg-[var(--neu-inset-bg)] text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white font-black text-sm flex items-center justify-center active:scale-90 transition"
              >
                -50
              </button>
              <div className="flex items-baseline space-x-1">
                <input
                  type="text"
                  inputMode="numeric"
                  value={portionGrams}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => handleGramsChange(cleanNumericInput(e.target.value, false))}
                  className="w-20 text-center bg-transparent text-xl font-black font-mono text-slate-800 dark:text-white focus:outline-none"
                />
                <span className="text-xs text-slate-500 dark:text-zinc-400 font-bold font-mono">г</span>
              </div>
              <button
                type="button"
                onClick={() => handleAdjustGrams(50)}
                className="w-9 h-9 rounded-lg bg-[var(--neu-inset-bg)] text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white font-black text-sm flex items-center justify-center active:scale-90 transition"
              >
                +50
              </button>
            </div>

            {/* Quick Actions (Повторная порция / удвоение) */}
            <div className="grid grid-cols-4 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={handleAddPortion}
                className="py-1.5 px-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-black active:scale-95 transition col-span-2"
                title="Добавить еще одну такую же порцию"
              >
                +1 порция (+{initialGrams}г)
              </button>
              <button
                type="button"
                onClick={() => handleMultiplyPortion(2)}
                className="py-1.5 px-1 rounded-xl bg-[var(--neu-surface)] hover:bg-white/10 text-slate-700 dark:text-zinc-300 border border-[var(--neu-border)] text-xs font-bold active:scale-95 transition"
                title="Удвоить вес"
              >
                ×2
              </button>
              <button
                type="button"
                onClick={() => handleAdjustGrams(100)}
                className="py-1.5 px-1 rounded-xl bg-[var(--neu-surface)] hover:bg-white/10 text-slate-700 dark:text-zinc-300 border border-[var(--neu-border)] text-xs font-bold active:scale-95 transition"
              >
                +100г
              </button>
            </div>
            <p className="text-[9.5px] text-slate-500 dark:text-zinc-400 leading-tight">
              💡 Если за день съели еще одну порцию этого же блюда — просто нажмите <strong>«+1 порция»</strong> или укажите новый вес. КБЖУ пересчитаются автоматически.
            </p>
          </div>

          {/* 3. Macros Grid (КБЖУ) */}
          <div className="space-y-1.5">
            <span className="text-[10px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider block">
              Пищевая ценность (КБЖУ)
            </span>
            <div className="grid grid-cols-4 gap-2 text-center font-mono">
              <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] p-2 rounded-2xl">
                <span className="text-[9px] text-[#fc4c02] font-bold uppercase block">Ккал</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={calories}
                  onChange={(e) => setCalories(cleanNumericInput(e.target.value, false))}
                  className="w-full text-center bg-transparent text-sm font-black text-slate-800 dark:text-white focus:outline-none"
                />
              </div>
              <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] p-2 rounded-2xl">
                <span className="text-[9px] text-emerald-500 font-bold uppercase block">Белки (г)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={protein}
                  onChange={(e) => setProtein(cleanNumericInput(e.target.value, true))}
                  className="w-full text-center bg-transparent text-sm font-black text-slate-800 dark:text-white focus:outline-none"
                />
              </div>
              <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] p-2 rounded-2xl">
                <span className="text-[9px] text-amber-500 font-bold uppercase block">Жиры (г)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={fat}
                  onChange={(e) => setFat(cleanNumericInput(e.target.value, true))}
                  className="w-full text-center bg-transparent text-sm font-black text-slate-800 dark:text-white focus:outline-none"
                />
              </div>
              <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] p-2 rounded-2xl">
                <span className="text-[9px] text-sky-500 font-bold uppercase block">Углев. (г)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={carbs}
                  onChange={(e) => setCarbs(cleanNumericInput(e.target.value, true))}
                  className="w-full text-center bg-transparent text-sm font-black text-slate-800 dark:text-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* 4. Ingredients Composition (Состав блюда) */}
          <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-3.5 space-y-2.5">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wide">
                  🍲 Состав блюда (ингредиенты)
                </span>
                <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-mono">
                  {ingredients.length} {ingredients.length === 1 ? 'ингредиент' : 'ингредиентов'}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Убирайте лишнее или добавляйте то, что есть в блюде (например, в супе: убрать лапшу, добавить сметану)
              </p>
            </div>

            {/* Current Ingredients Chips */}
            <div className="flex flex-wrap gap-1.5 min-h-[32px] p-2 bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-xl">
              {ingredients.length === 0 ? (
                <span className="text-[11px] text-slate-400 dark:text-zinc-500 italic py-0.5">
                  Состав пока пуст. Добавьте ингредиенты ниже:
                </span>
              ) : (
                ingredients.map((ing, idx) => {
                  const title = typeof ing === 'string' ? ing : (ing.name || '');
                  return (
                    <span 
                      key={idx}
                      className="inline-flex items-center space-x-1.5 text-xs bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] text-slate-800 dark:text-zinc-200 px-2.5 py-1 rounded-xl shadow-xs"
                    >
                      <span className="font-medium">{title}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveIngredient(idx)}
                        className="text-slate-400 hover:text-rose-500 font-black text-xs ml-0.5 transition cursor-pointer"
                        title="Убрать ингредиент"
                      >
                        ✕
                      </button>
                    </span>
                  );
                })
              )}
            </div>

            {/* Add Ingredient Input */}
            <form onSubmit={handleAddIngredient} className="flex space-x-1.5 pt-0.5">
              <input 
                type="text" 
                value={newIngName}
                onChange={(e) => setNewIngName(e.target.value)}
                placeholder="Добавить ингредиент (например, сметана, сухарики)..."
                className="flex-1 bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-white placeholder-slate-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={!newIngName.trim()}
                className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-gym-950 font-black text-xs active:scale-95 transition cursor-pointer disabled:cursor-not-allowed shrink-0"
              >
                + Добавить
              </button>
            </form>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-[var(--neu-border-subtle)] bg-[var(--neu-inset-bg)] space-y-2">
          <button
            type="button"
            disabled={isSaving || !mealName.trim()}
            onClick={handleSubmit}
            className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-gym-950 font-black text-sm uppercase tracking-wider shadow-lg shadow-emerald-500/25 active:scale-98 transition flex items-center justify-center space-x-2 cursor-pointer"
          >
            <span>✓</span>
            <span>{isSaving ? 'Сохранение...' : 'Сохранить изменения'}</span>
          </button>
          
          <button
            type="button"
            disabled={isDeleting}
            onClick={handleDelete}
            className="w-full py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/20 text-xs font-bold active:scale-98 transition flex items-center justify-center space-x-1.5 cursor-pointer"
          >
            <span>🗑️</span>
            <span>{isDeleting ? 'Удаление...' : 'Удалить этот прием пищи'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof ReactDOM !== 'undefined' && ReactDOM.createPortal
    ? ReactDOM.createPortal(modalContent, document.body)
    : modalContent;
}

// ==========================================
// 📸 FOOD PHOTO ANALYSIS & KBJU MODAL
// ==========================================
function FoodPhotoAnalysisModal({ isOpen, onClose, userProfile, onMealLogged, initialTab = 'manual' }) {
  const [activeTab, setActiveTab] = useState(initialTab || 'manual'); // 'manual' | 'photo' | 'history' | 'quick'
  const [photoPreview, setPhotoPreview] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [customDishName, setCustomDishName] = useState('');
  const [portionGrams, setPortionGrams] = useState(150);
  const [userHint, setUserHint] = useState('');
  const [todayMeals, setTodayMeals] = useState([]);
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  // Manual input states
  const [manualDishName, setManualDishName] = useState('');
  const [manualPortionGrams, setManualPortionGrams] = useState(0);
  const [manualCalories, setManualCalories] = useState('');
  const [manualProtein, setManualProtein] = useState('');
  const [manualFat, setManualFat] = useState('');
  const [manualCarbs, setManualCarbs] = useState('');
  const [manualPer100g, setManualPer100g] = useState(null);
  const [manualIngredients, setManualIngredients] = useState([]);
  const [newManualIng, setNewManualIng] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [isEstimating, setIsEstimating] = useState(false);
  const [estimateNotice, setEstimateNotice] = useState('');
  const [isSavingManual, setIsSavingManual] = useState(false);
  const searchDebounceRef = useRef(null);

  // Photo ingredients states
  const [photoIngredients, setPhotoIngredients] = useState([]);
  const [newPhotoIng, setNewPhotoIng] = useState('');

  // Editing meal modal in History tab
  const [editingMeal, setEditingMeal] = useState(null);

  // Onlyfits recipes state
  const [recipesList, setRecipesList] = useState([]);
  const [selectedRecipeCategory, setSelectedRecipeCategory] = useState('all');
  const [recipeQuery, setRecipeQuery] = useState('');
  const [isLoadingRecipes, setIsLoadingRecipes] = useState(false);

  useEffect(() => {
    if (activeTab === 'quick' && recipesList.length === 0) {
      setIsLoadingRecipes(true);
      fetch('/api/nutrition/recipes')
        .then(r => r.ok ? r.json() : [])
        .then(data => {
          if (Array.isArray(data) && data.length > 0) setRecipesList(data);
          setIsLoadingRecipes(false);
        })
        .catch(() => setIsLoadingRecipes(false));
    }
  }, [activeTab]);

  const handleCustomizeRecipe = (recipe) => {
    triggerHaptic('light');
    setActiveTab('manual');
    setManualDishName(recipe.name);
    const pG = recipe.portion_grams || 150;
    setManualPortionGrams(pG);
    const per100 = {
      calories: Math.round(((recipe.calories || 0) / pG) * 100),
      protein: Math.round(((recipe.protein || 0) / pG) * 100 * 10) / 10,
      fat: Math.round(((recipe.fat || 0) / pG) * 100 * 10) / 10,
      carbs: Math.round(((recipe.carbs || 0) / pG) * 100 * 10) / 10
    };
    setManualPer100g(per100);
    setManualCalories(String(recipe.calories || ''));
    setManualProtein(String(recipe.protein || ''));
    setManualFat(String(recipe.fat || ''));
    setManualCarbs(String(recipe.carbs || ''));
    if (Array.isArray(recipe.ingredients)) {
      setManualIngredients(recipe.ingredients.map(i => ({ name: typeof i === 'string' ? i : i.name })));
    }
  };

  const resetManualState = () => {
    setManualDishName('');
    setManualPortionGrams(0);
    setManualCalories('');
    setManualProtein('');
    setManualFat('');
    setManualCarbs('');
    setManualPer100g(null);
    setManualIngredients([]);
    setNewManualIng('');
    setSuggestions([]);
    setIsEstimating(false);
    setEstimateNotice('');
    setIsSavingManual(false);
  };

  const handleManualNameChange = (val) => {
    setManualDishName(val);
    setEstimateNotice('');
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);

    const q = (val || '').trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }

    searchDebounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/nutrition/foods?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const list = await res.json();
          setSuggestions(list || []);
        }
      } catch (e) {}
    }, 200);
  };

  const handleSelectSuggestion = (item) => {
    triggerHaptic('light');
    setManualDishName(item.name);
    setManualIngredients([{ name: item.name }]);
    const defaultServing = item.serving_default_g || 150;
    setManualPortionGrams(defaultServing);

    const per100 = {
      calories: item.cal_per_100g || 0,
      protein: item.protein_per_100g || 0,
      fat: item.fat_per_100g || 0,
      carbs: item.carbs_per_100g || 0
    };
    setManualPer100g(per100);

    const mult = defaultServing / 100.0;
    setManualCalories(String(Math.round(per100.calories * mult)));
    setManualProtein(String(Math.round(per100.protein * mult * 10) / 10));
    setManualFat(String(Math.round(per100.fat * mult * 10) / 10));
    setManualCarbs(String(Math.round(per100.carbs * mult * 10) / 10));
    setSuggestions([]);
    setEstimateNotice('Выбрано из справочника');
  };

  const handleAddManualIngredient = (e) => {
    if (e) e.preventDefault();
    const name = newManualIng.trim();
    if (!name) return;
    triggerHaptic('light');
    setManualIngredients(prev => [...prev, { name }]);
    setNewManualIng('');
  };

  const handleRemoveManualIngredient = (idx) => {
    triggerHaptic('light');
    setManualIngredients(prev => prev.filter((_, i) => i !== idx));
  };

  const handleAddPhotoIngredient = (e) => {
    if (e) e.preventDefault();
    const name = newPhotoIng.trim();
    if (!name) return;
    triggerHaptic('light');
    setPhotoIngredients(prev => [...prev, { name }]);
    setNewPhotoIng('');
  };

  const handleRemovePhotoIngredient = (idx) => {
    triggerHaptic('light');
    setPhotoIngredients(prev => prev.filter((_, i) => i !== idx));
  };

  const handlePhotoPortionChange = (newGrams) => {
    if (newGrams === '' || newGrams === null || newGrams === undefined) {
      setPortionGrams('');
      return;
    }
    const parsed = parseFloat(newGrams);
    const g = isNaN(parsed) ? 0 : Math.max(0, Math.min(5000, Math.round(parsed)));
    setPortionGrams(String(newGrams) === '0' || newGrams === 0 ? '0' : g);
  };

  const handleAdjustPhotoPortion = (delta) => {
    triggerHaptic('light');
    const cur = parseFloat(portionGrams) || 0;
    handlePhotoPortionChange(Math.max(0, cur + delta));
  };

  const handlePortionChange = (newGrams) => {
    if (newGrams === '' || newGrams === null || newGrams === undefined) {
      setManualPortionGrams('');
      if (manualPer100g) {
        setManualCalories('0');
        setManualProtein('0');
        setManualFat('0');
        setManualCarbs('0');
      }
      return;
    }

    const parsed = parseFloat(newGrams);
    const g = isNaN(parsed) ? 0 : Math.max(0, Math.min(5000, Math.round(parsed)));
    setManualPortionGrams(String(newGrams) === '0' || newGrams === 0 ? '0' : g);

    if (manualPer100g) {
      const mult = g / 100.0;
      setManualCalories(String(Math.round(manualPer100g.calories * mult)));
      setManualProtein(String(Math.round(manualPer100g.protein * mult * 10) / 10));
      setManualFat(String(Math.round(manualPer100g.fat * mult * 10) / 10));
      setManualCarbs(String(Math.round(manualPer100g.carbs * mult * 10) / 10));
    }
  };

  const handleCalculateKcalFromMacros = () => {
    triggerHaptic('light');
    const p = parseFloat(manualProtein) || 0;
    const f = parseFloat(manualFat) || 0;
    const c = parseFloat(manualCarbs) || 0;
    const calculated = Math.round(p * 4 + f * 9 + c * 4);
    setManualCalories(String(calculated));
  };

  const handleAiEstimate = async () => {
    const text = manualDishName.trim();
    if (!text) return;
    triggerHaptic('medium');
    setIsEstimating(true);
    setEstimateNotice('');
    setSuggestions([]);

    try {
      const res = await fetch('/api/nutrition/estimate-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.detected_dish) setManualDishName(data.detected_dish);
        const parsedG = parseFloat(data.portion_grams);
        const g = !isNaN(parsedG) ? Math.max(0, parsedG) : (parseFloat(manualPortionGrams) || 0);
        setManualPortionGrams(g);

        if (Array.isArray(data.ingredients) && data.ingredients.length > 0) {
          setManualIngredients(data.ingredients.map(i => typeof i === 'string' ? { name: i } : i));
        } else if (data.detected_dish) {
          setManualIngredients([{ name: data.detected_dish }]);
        }

        if (data.per_100g) {
          setManualPer100g(data.per_100g);
        }
        if (data.total) {
          setManualCalories(String(Math.round(data.total.calories)));
          setManualProtein(String(Math.round(data.total.protein * 10) / 10));
          setManualFat(String(Math.round(data.total.fat * 10) / 10));
          setManualCarbs(String(Math.round(data.total.carbs * 10) / 10));
        }
        setEstimateNotice(data.source === 'gemini_text_ai' ? '✨ Рассчитано через ИИ' : '🎯 Подобрано из базы');
      }
    } catch (e) {
      alert('Не удалось связаться с сервером');
    } finally {
      setIsEstimating(false);
    }
  };

  const handleSaveManualMeal = async () => {
    const name = manualDishName.trim();
    if (!name) {
      alert('Пожалуйста, укажите название блюда');
      return;
    }
    const kcal = parseFloat(manualCalories) || 0;
    const p = parseFloat(manualProtein) || 0;
    const f = parseFloat(manualFat) || 0;
    const c = parseFloat(manualCarbs) || 0;
    const parsedGrams = parseFloat(manualPortionGrams);
    const g = !isNaN(parsedGrams) ? Math.max(0, parsedGrams) : 0;

    setIsSavingManual(true);
    triggerHaptic('success');

    try {
      const u = getTelegramUser();
      const uId = u?.id || 'default';
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      const res = await fetch('/api/nutrition/meals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-user-id': uId
        },
        body: JSON.stringify({
          meal_name: name,
          calories: kcal,
          protein: p,
          fat: f,
          carbs: c,
          portion_grams: g,
          ingredients: manualIngredients,
          image_url: ''
        })
      });

      let loggedData = null;
      if (res.ok) {
        loggedData = await res.json().catch(() => null);
      }

      const newMealObj = loggedData || {
        id: 'm_' + Date.now(),
        date: todayStr,
        meal_name: name,
        calories: kcal,
        protein: p,
        fat: f,
        carbs: c,
        portion_grams: g,
        ingredients: manualIngredients,
        created_at: new Date().toISOString()
      };

      const existingMeals = getStoredNutritionMeals(uId);
      const updatedMeals = [newMealObj, ...existingMeals.filter(m => m.id !== newMealObj.id)];
      saveStoredNutritionMeals(uId, updatedMeals);

      resetManualState();
      resetPhotoState();
      if (typeof onMealLogged === 'function') onMealLogged();
      onClose();
    } catch (err) {
      alert('Ошибка при сохранении блюда');
    } finally {
      setIsSavingManual(false);
    }
  };

  const compressImage = (dataUrl) => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 800;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  };

  const fetchMeals = async () => {
    try {
      const u = getTelegramUser();
      const res = await fetch('/api/nutrition/today', {
        headers: { 'x-telegram-user-id': u?.id || 'default' }
      });
      if (res.ok) {
        const data = await res.json();
        setTodayMeals(data.meals || []);
      }
    } catch (e) {}
  };

  const resetPhotoState = () => {
    setPhotoPreview(null);
    setIsScanning(false);
    setAnalysisResult(null);
    setCustomDishName('');
    setPortionGrams(150);
    setUserHint('');
    setPhotoIngredients([]);
    setNewPhotoIng('');
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const handleClose = () => {
    resetPhotoState();
    resetManualState();
    onClose();
  };

  useEffect(() => {
    if (isOpen) {
      if (initialTab) {
        setActiveTab(initialTab);
      }
      resetPhotoState();
      resetManualState();
      fetchMeals();
      const tg = window.Telegram?.WebApp;
      if (tg?.BackButton) {
        tg.BackButton.show();
        const handleBack = () => handleClose();
        tg.BackButton.onClick(handleBack);
        return () => {
          tg.BackButton.offClick(handleBack);
          tg.BackButton.hide();
        };
      }
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    triggerHaptic('medium');
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const rawDataUrl = ev.target.result;
      setPhotoPreview(rawDataUrl);
      setIsScanning(true);

      try {
        const compressedDataUrl = await compressImage(rawDataUrl);
        const res = await fetch('/api/nutrition/analyze-photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image_data: compressedDataUrl,
            filename: file.name,
            hint: userHint
          })
        });

        if (res.ok) {
          const result = await res.json();
          setAnalysisResult(result);
          setCustomDishName(result.detected_dish || 'Блюдо');
          setPortionGrams(Math.round(result.portion_grams) || 150);
          const ings = Array.isArray(result.ingredients) && result.ingredients.length > 0
            ? result.ingredients.map(i => typeof i === 'string' ? { name: i } : i)
            : (result.detected_dish ? [{ name: result.detected_dish }] : []);
          setPhotoIngredients(ings);
        } else {
          // Graceful fallback if server error
          const fallback = {
            detected_dish: 'Спортивное блюдо',
            portion_grams: 150,
            confidence: 0.85,
            total: { calories: 350, protein: 30, fat: 10, carbs: 35 },
            per_100g: { calories: 140, protein: 12, fat: 4, carbs: 14 },
            breakdown: ['Белок + гарнир']
          };
          setAnalysisResult(fallback);
          setCustomDishName(fallback.detected_dish);
          setPortionGrams(150);
          setPhotoIngredients([{ name: 'Белок + гарнир' }]);
        }
      } catch (err) {
        console.error('Scan error:', err);
        const fallback = {
          detected_dish: 'Спортивное блюдо',
          portion_grams: 150,
          confidence: 0.85,
          total: { calories: 350, protein: 30, fat: 10, carbs: 35 },
          per_100g: { calories: 140, protein: 12, fat: 4, carbs: 14 },
          breakdown: ['Белок + гарнир']
        };
        setAnalysisResult(fallback);
        setCustomDishName(fallback.detected_dish);
        setPortionGrams(150);
        setPhotoIngredients([{ name: 'Белок + гарнир' }]);
      } finally {
        setTimeout(() => setIsScanning(false), 500);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSelectAlternative = (alt) => {
    triggerHaptic('light');
    setCustomDishName(alt.name);
    setPortionGrams(alt.portion_grams || 250);
    setPhotoIngredients([{ name: alt.name }]);
    if (analysisResult) {
      setAnalysisResult({
        ...analysisResult,
        detected_dish: alt.name,
        total: {
          calories: alt.calories,
          protein: alt.protein,
          fat: alt.fat,
          carbs: alt.carbs
        }
      });
    }
  };

  const handleSaveMeal = async () => {
    if (!analysisResult) return;
    triggerHaptic('success');

    const parsedG = parseFloat(portionGrams);
    const finalPortionGrams = !isNaN(parsedG) ? Math.max(0, parsedG) : (Math.round(analysisResult.portion_grams) || 150);

    const per100 = analysisResult.per_100g || {
      calories: finalPortionGrams > 0 ? analysisResult.total.calories / (finalPortionGrams / 100) : (analysisResult.total?.calories || 0),
      protein: finalPortionGrams > 0 ? analysisResult.total.protein / (finalPortionGrams / 100) : (analysisResult.total?.protein || 0),
      fat: finalPortionGrams > 0 ? analysisResult.total.fat / (finalPortionGrams / 100) : (analysisResult.total?.fat || 0),
      carbs: finalPortionGrams > 0 ? analysisResult.total.carbs / (finalPortionGrams / 100) : (analysisResult.total?.carbs || 0),
    };

    const mult = finalPortionGrams / 100.0;
    const finalKcal = Math.round(per100.calories * mult);
    const finalP = Math.round(per100.protein * mult * 10) / 10;
    const finalF = Math.round(per100.fat * mult * 10) / 10;
    const finalC = Math.round(per100.carbs * mult * 10) / 10;

    try {
      const u = getTelegramUser();
      const uId = u?.id || 'default';
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const dishTitle = customDishName || analysisResult.detected_dish;

      const res = await fetch('/api/nutrition/meals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-user-id': uId
        },
        body: JSON.stringify({
          meal_name: dishTitle,
          calories: finalKcal,
          protein: finalP,
          fat: finalF,
          carbs: finalC,
          portion_grams: finalPortionGrams,
          ingredients: photoIngredients,
          image_url: ''
        })
      });

      let loggedMealData = null;
      if (res.ok) {
        loggedMealData = await res.json().catch(() => null);
      }

      // Persist locally immediately!
      const newMealObj = loggedMealData || {
        id: 'm_' + Date.now(),
        date: todayStr,
        meal_name: dishTitle,
        calories: finalKcal,
        protein: finalP,
        fat: finalF,
        carbs: finalC,
        portion_grams: finalPortionGrams,
        ingredients: photoIngredients,
        created_at: new Date().toISOString()
      };
      const existingMeals = getStoredNutritionMeals(uId);
      const updatedMeals = [newMealObj, ...existingMeals.filter(m => m.id !== newMealObj.id)];
      saveStoredNutritionMeals(uId, updatedMeals);

      resetPhotoState();
      if (typeof onMealLogged === 'function') onMealLogged();
      onClose();
    } catch (e) {
      alert('Ошибка при сохранении блюда');
    }
  };

  const handleDeleteMeal = async (mealId) => {
    if (!confirm('Удалить эту запись приема пищи?')) return;
    try {
      const u = getTelegramUser();
      const uId = u?.id || 'default';
      
      const existingMeals = getStoredNutritionMeals(uId);
      const updatedMeals = existingMeals.filter(m => String(m.id) !== String(mealId));
      saveStoredNutritionMeals(uId, updatedMeals);

      setTodayMeals(prev => prev.filter(m => m.id !== mealId));
      if (typeof onMealLogged === 'function') onMealLogged();

      await fetch(`/api/nutrition/meals/${mealId}`, {
        method: 'DELETE',
        headers: { 'x-telegram-user-id': uId }
      }).catch(() => {});
    } catch (e) {}
  };

  const handleUpdateMeal = async (updatedData) => {
    try {
      const u = getTelegramUser();
      const uId = u?.id || 'default';
      const res = await fetch(`/api/nutrition/meals/${updatedData.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-user-id': uId
        },
        body: JSON.stringify(updatedData)
      });
      let saved = updatedData;
      if (res.ok) {
        const fromServer = await res.json();
        if (fromServer && fromServer.id) saved = fromServer;
      }
      setTodayMeals(prev => prev.map(m => String(m.id) === String(saved.id) ? saved : m));
      const existingMeals = getStoredNutritionMeals(uId);
      const updatedMeals = existingMeals.map(m => String(m.id) === String(saved.id) ? saved : m);
      saveStoredNutritionMeals(uId, updatedMeals);
      if (typeof onMealLogged === 'function') onMealLogged();
    } catch (e) {
      alert('Ошибка при обновлении: ' + (e.message || ''));
    }
  };

  const handleQuickAddPortionToMeal = async (meal) => {
    triggerHaptic('light');
    const baseG = parseFloat(meal.portion_grams) || 100;
    const currentG = parseFloat(meal.portion_grams) || 100;
    const newG = currentG + (baseG > 0 ? baseG : 100);
    const mult = currentG > 0 ? newG / currentG : 2;

    const updatedData = {
      id: meal.id,
      meal_name: meal.meal_name,
      portion_grams: newG,
      calories: Math.round((parseFloat(meal.calories) || 0) * mult),
      protein: Math.round((parseFloat(meal.protein) || 0) * mult * 10) / 10,
      fat: Math.round((parseFloat(meal.fat) || 0) * mult * 10) / 10,
      carbs: Math.round((parseFloat(meal.carbs) || 0) * mult * 10) / 10,
      ingredients: meal.ingredients || []
    };
    await handleUpdateMeal(updatedData);
  };

  const handleQuickAdd = async (food) => {
    triggerHaptic('success');
    try {
      const u = getTelegramUser();
      const uId = u?.id || 'default';
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      const res = await fetch('/api/nutrition/meals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-user-id': uId
        },
        body: JSON.stringify({
          meal_name: food.name,
          calories: food.calories,
          protein: food.protein,
          fat: food.fat,
          carbs: food.carbs,
          portion_grams: food.portion_grams
        })
      });

      let loggedMealData = null;
      if (res.ok) {
        loggedMealData = await res.json().catch(() => null);
      }

      const newMealObj = loggedMealData || {
        id: 'm_' + Date.now(),
        date: todayStr,
        meal_name: food.name,
        calories: food.calories,
        protein: food.protein,
        fat: food.fat,
        carbs: food.carbs,
        portion_grams: food.portion_grams,
        created_at: new Date().toISOString()
      };
      const existingMeals = getStoredNutritionMeals(uId);
      const updatedMeals = [newMealObj, ...existingMeals.filter(m => m.id !== newMealObj.id)];
      saveStoredNutritionMeals(uId, updatedMeals);

      if (typeof onMealLogged === 'function') onMealLogged();
      onClose();
    } catch (e) {}
  };

  const QUICK_FOODS = [
    { name: 'Куриное филе с рисом', portion_grams: 300, calories: 375, protein: 43.5, fat: 5.4, carbs: 45.0, icon: '🍗' },
    { name: 'Гречка с говядиной', portion_grams: 300, calories: 420, protein: 39.0, fat: 11.4, carbs: 43.5, icon: '🥩' },
    { name: 'Овсянка с бананом', portion_grams: 300, calories: 360, protein: 28.5, fat: 6.6, carbs: 52.5, icon: '🥣' },
    { name: 'Творог 5% с ягодами', portion_grams: 200, calories: 270, protein: 32.0, fat: 9.0, carbs: 16.0, icon: '🧀' },
    { name: 'Стейк из лосося с овощами', portion_grams: 280, calories: 434, protein: 39.2, fat: 26.6, carbs: 11.2, icon: '🐟' },
    { name: 'Сывороточный протеин', portion_grams: 350, calories: 228, protein: 30.8, fat: 4.2, carbs: 15.8, icon: '🥤' }
  ];

  const basePhotoGrams = analysisResult ? (Math.round(analysisResult.portion_grams) || 150) : 150;
  const numPhotoGrams = parseFloat(portionGrams);
  const currentPhotoGrams = !isNaN(numPhotoGrams) ? Math.max(0, numPhotoGrams) : 0;
  const currentMult = currentPhotoGrams / 100.0;
  const currentCalcKcal = analysisResult ? Math.round((parseFloat(analysisResult.per_100g?.calories) || (parseFloat(analysisResult.total?.calories) / ((analysisResult.portion_grams || 100) / 100))) * currentMult) : 0;
  const currentCalcP = analysisResult ? Math.round((parseFloat(analysisResult.per_100g?.protein) || (parseFloat(analysisResult.total?.protein) / ((analysisResult.portion_grams || 100) / 100))) * currentMult * 10) / 10 : 0;
  const currentCalcF = analysisResult ? Math.round((parseFloat(analysisResult.per_100g?.fat) || (parseFloat(analysisResult.total?.fat) / ((analysisResult.portion_grams || 100) / 100))) * currentMult * 10) / 10 : 0;
  const currentCalcC = analysisResult ? Math.round((parseFloat(analysisResult.per_100g?.carbs) || (parseFloat(analysisResult.total?.carbs) / ((analysisResult.portion_grams || 100) / 100))) * currentMult * 10) / 10 : 0;

  const modalContent = (
    <div 
      className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-md flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={handleClose}
    >
      <div 
        className="w-full max-w-lg bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-[var(--neu-border-subtle)] flex items-center justify-between bg-[var(--neu-inset-bg)]">
          <div className="flex items-center space-x-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
            <h3 className="text-base font-black text-slate-800 dark:text-white">
              Анализатор питания & БЖУ
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-8 h-8 rounded-full bg-slate-300/60 dark:bg-white/5 hover:bg-slate-300 dark:hover:bg-white/10 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center font-bold text-sm transition cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Tab Controls */}
        <div className="grid grid-cols-4 gap-1 p-2 bg-[var(--neu-inset-bg)] border-b border-[var(--neu-border-subtle)] text-[11px]">
          <button
            type="button"
            onClick={() => { setActiveTab('manual'); triggerHaptic('light'); }}
            className={`py-2 px-1 rounded-xl font-bold transition flex items-center justify-center space-x-1 cursor-pointer ${
              activeTab === 'manual'
                ? 'bg-emerald-500 text-gym-950 font-black shadow-md'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>✍️</span>
            <span>Вручную</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('photo'); triggerHaptic('light'); }}
            className={`py-2 px-1 rounded-xl font-bold transition flex items-center justify-center space-x-1 cursor-pointer ${
              activeTab === 'photo'
                ? 'bg-emerald-500 text-gym-950 font-black shadow-md'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>📸</span>
            <span>По фото</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('quick'); triggerHaptic('light'); }}
            className={`py-2 px-1 rounded-xl font-bold transition flex items-center justify-center space-x-1 cursor-pointer ${
              activeTab === 'quick'
                ? 'bg-emerald-500 text-gym-950 font-black shadow-md'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>🥗</span>
            <span>Рецепты Onlyfits</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('history'); triggerHaptic('light'); }}
            className={`py-2 px-1 rounded-xl font-bold transition flex items-center justify-center space-x-1 cursor-pointer ${
              activeTab === 'history'
                ? 'bg-emerald-500 text-gym-950 font-black shadow-md'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>📋</span>
            <span>Съедено ({todayMeals.length})</span>
          </button>
        </div>

        {/* Body Content */}
        <div className="p-4 overflow-y-auto space-y-4">
          {activeTab === 'manual' && (
            <div className="space-y-4">
              {/* Dish Name with Live Autocomplete */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-black text-zinc-300 uppercase tracking-wider">
                    Название блюда или продукта
                  </label>
                  {estimateNotice && (
                    <span className="text-[10px] font-mono font-bold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                      {estimateNotice}
                    </span>
                  )}
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={manualDishName}
                    onChange={(e) => handleManualNameChange(e.target.value)}
                    placeholder="Например: Творог 5%, Куриная грудка с рисом, Банан..."
                    className="w-full bg-[#121316] border border-white/10 rounded-2xl px-3.5 py-3 text-sm font-bold text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition"
                  />
                  {manualDishName && (
                    <button
                      type="button"
                      onClick={() => { setManualDishName(''); setSuggestions([]); setEstimateNotice(''); }}
                      className="absolute right-3.5 top-3.5 text-zinc-500 hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* AI Estimator Button */}
                <button
                  type="button"
                  disabled={!manualDishName.trim() || isEstimating}
                  onClick={handleAiEstimate}
                  className="w-full mt-1 py-2 px-3 rounded-xl bg-gradient-to-r from-emerald-500/15 to-teal-500/15 hover:from-emerald-500/25 hover:to-teal-500/25 border border-emerald-500/35 text-emerald-300 font-bold text-xs flex items-center justify-center space-x-1.5 active:scale-98 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>{isEstimating ? '⏳' : '✨'}</span>
                  <span>{isEstimating ? 'ИИ анализирует состав...' : 'Рассчитать КБЖУ по описанию через ИИ'}</span>
                </button>

                {/* Autocomplete Dropdown */}
                {suggestions.length > 0 && (
                  <div className="bg-[#121316] border border-emerald-500/30 rounded-2xl p-2 space-y-1 max-h-48 overflow-y-auto shadow-2xl animate-in fade-in duration-100">
                    <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider px-2 py-1 flex items-center justify-between">
                      <span>Продукты из базы ({suggestions.length})</span>
                      <span className="text-[9px] text-zinc-500 font-mono">нажмите для автозаполнения</span>
                    </div>
                    {suggestions.map((item) => (
                      <div
                        key={item.id || item.name}
                        onClick={() => handleSelectSuggestion(item)}
                        className="p-2.5 rounded-xl hover:bg-white/5 active:bg-emerald-500/10 cursor-pointer flex items-center justify-between text-xs transition border border-transparent hover:border-white/5"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="font-bold text-white truncate">{item.name}</div>
                          <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
                            на 100г: <span className="text-amber-400 font-bold">{item.cal_per_100g} ккал</span> · Б:{item.protein_per_100g}г · Ж:{item.fat_per_100g}г · У:{item.carbs_per_100g}г
                          </div>
                        </div>
                        <span className="text-[10px] text-emerald-400 font-mono font-bold bg-emerald-500/15 border border-emerald-500/30 px-2 py-1 rounded-lg shrink-0">
                          + Выбрать
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Portion Selector */}
              <div className="bg-[#121316] border border-white/5 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span className="font-bold text-zinc-300 uppercase tracking-wider text-[11px]">Вес порции:</span>
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        const cur = parseFloat(manualPortionGrams) || 0;
                        handlePortionChange(Math.max(0, cur - 25));
                      }}
                      className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white font-black flex items-center justify-center text-sm cursor-pointer active:scale-90 transition"
                    >
                      -
                    </button>
                    <div className="flex items-center bg-black/50 border border-white/10 rounded-xl px-2.5 py-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={manualPortionGrams}
                        onChange={(e) => handlePortionChange(cleanNumericInput(e.target.value, false))}
                        onBlur={() => {
                          if (manualPortionGrams === '' || manualPortionGrams === null || manualPortionGrams === undefined) {
                            handlePortionChange(0);
                          }
                        }}
                        className="w-14 bg-transparent text-center font-mono font-black text-white text-sm focus:outline-none"
                      />
                      <span className="text-zinc-400 text-xs font-mono ml-0.5">г</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        const cur = parseFloat(manualPortionGrams) || 0;
                        handlePortionChange(cur + 25);
                      }}
                      className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white font-black flex items-center justify-center text-sm cursor-pointer active:scale-90 transition"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Preset Gram Buttons */}
                <div className="grid grid-cols-6 gap-1 pt-1">
                  {[0, 50, 100, 150, 200, 250].map((g) => {
                    const isSelected = manualPortionGrams !== '' && (parseFloat(manualPortionGrams) || 0) === g;
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() => { triggerHaptic('light'); handlePortionChange(g); }}
                        className={`py-1 rounded-lg font-mono text-[11px] font-bold transition active:scale-95 cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-500 text-gym-950 font-black shadow'
                            : 'bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {g}г
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Macros Input Grid (КБЖУ) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-zinc-300 uppercase tracking-wider">Макронутриенты (КБЖУ)</span>
                  <button
                    type="button"
                    onClick={handleCalculateKcalFromMacros}
                    className="text-[10px] font-mono text-emerald-400 hover:text-emerald-300 font-bold bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-lg active:scale-95 transition cursor-pointer"
                    title="Рассчитать ккал по формуле: Б*4 + Ж*9 + У*4"
                  >
                    ⚡ Рассчитать ккал
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {/* Calories */}
                  <div className="bg-[#121316] border border-white/5 rounded-2xl p-2.5 text-center space-y-1">
                    <label className="text-[9.5px] font-bold text-[#fc4c02] uppercase tracking-wider block">Калории</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={manualCalories}
                      onChange={(e) => setManualCalories(cleanNumericInput(e.target.value, false))}
                      placeholder="0"
                      className="w-full bg-black/40 border border-white/10 rounded-xl py-1 text-center font-mono font-black text-white text-base focus:outline-none focus:border-[#fc4c02]"
                    />
                    <span className="text-[9px] text-zinc-500 block font-mono">ккал</span>
                  </div>

                  {/* Protein */}
                  <div className="bg-[#121316] border border-white/5 rounded-2xl p-2.5 text-center space-y-1">
                    <label className="text-[9.5px] font-bold text-emerald-400 uppercase tracking-wider block">Белки</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={manualProtein}
                      onChange={(e) => setManualProtein(cleanNumericInput(e.target.value, true))}
                      placeholder="0"
                      className="w-full bg-black/40 border border-white/10 rounded-xl py-1 text-center font-mono font-black text-emerald-400 text-base focus:outline-none focus:border-emerald-500"
                    />
                    <span className="text-[9px] text-zinc-500 block font-mono">грамм</span>
                  </div>

                  {/* Fat */}
                  <div className="bg-[#121316] border border-white/5 rounded-2xl p-2.5 text-center space-y-1">
                    <label className="text-[9.5px] font-bold text-amber-400 uppercase tracking-wider block">Жиры</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={manualFat}
                      onChange={(e) => setManualFat(cleanNumericInput(e.target.value, true))}
                      placeholder="0"
                      className="w-full bg-black/40 border border-white/10 rounded-xl py-1 text-center font-mono font-black text-amber-400 text-base focus:outline-none focus:border-amber-500"
                    />
                    <span className="text-[9px] text-zinc-500 block font-mono">грамм</span>
                  </div>

                  {/* Carbs */}
                  <div className="bg-[#121316] border border-white/5 rounded-2xl p-2.5 text-center space-y-1">
                    <label className="text-[9.5px] font-bold text-sky-400 uppercase tracking-wider block">Углеводы</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={manualCarbs}
                      onChange={(e) => setManualCarbs(cleanNumericInput(e.target.value, true))}
                      placeholder="0"
                      className="w-full bg-black/40 border border-white/10 rounded-xl py-1 text-center font-mono font-black text-sky-400 text-base focus:outline-none focus:border-sky-500"
                    />
                    <span className="text-[9px] text-zinc-500 block font-mono">грамм</span>
                  </div>
                </div>
              </div>

              {/* Ingredients Composition Manager */}
              <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wide">
                    🍲 Состав блюда (ингредиенты)
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-mono">
                    {manualIngredients.length} {manualIngredients.length === 1 ? 'ингредиент' : 'ингредиентов'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                  Добавьте составные части блюда (например, для супа: курица, лапша, зелень)
                </p>

                {manualIngredients.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 p-2 bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-xl">
                    {manualIngredients.map((ing, idx) => {
                      const title = typeof ing === 'string' ? ing : (ing.name || '');
                      return (
                        <span 
                          key={idx}
                          className="inline-flex items-center space-x-1.5 text-xs bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] text-slate-800 dark:text-zinc-200 px-2.5 py-1 rounded-xl shadow-xs"
                        >
                          <span className="font-medium">{title}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveManualIngredient(idx)}
                            className="text-slate-400 hover:text-rose-500 font-black text-xs ml-0.5 transition cursor-pointer"
                            title="Убрать ингредиент"
                          >
                            ✕
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                <div className="flex space-x-1.5 pt-0.5">
                  <input 
                    type="text" 
                    value={newManualIng}
                    onChange={(e) => setNewManualIng(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddManualIngredient(); } }}
                    placeholder="Добавить ингредиент (например, курица, сыр, зелень)..."
                    className="flex-1 bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-white placeholder-slate-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddManualIngredient}
                    disabled={!newManualIng.trim()}
                    className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-gym-950 font-black text-xs active:scale-95 transition cursor-pointer disabled:cursor-not-allowed shrink-0"
                  >
                    + Добавить
                  </button>
                </div>
              </div>

              {/* Primary Save Button */}
              <button
                type="button"
                disabled={isSavingManual || !manualDishName.trim()}
                onClick={handleSaveManualMeal}
                className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-gym-950 font-black text-sm uppercase tracking-wider shadow-lg shadow-emerald-500/25 active:scale-98 transition flex items-center justify-center space-x-2 cursor-pointer disabled:cursor-not-allowed"
              >
                <span>✓</span>
                <span>{isSavingManual ? 'Сохранение...' : 'Записать в дневник питания'}</span>
              </button>
            </div>
          )}

          {activeTab === 'photo' && (
            <div className="space-y-4">
              {/* Direct Camera Capture (forces camera on mobile) */}
              <input 
                type="file" 
                ref={cameraInputRef} 
                accept="image/*" 
                capture="environment" 
                className="hidden" 
                onChange={handleFileChange} 
              />
              {/* Gallery / File Picker (opens gallery or file browser) */}
              <input 
                type="file" 
                ref={galleryInputRef} 
                accept="image/*" 
                className="hidden" 
                onChange={handleFileChange} 
              />

              {!photoPreview ? (
                /* Camera & Gallery Trigger Area */
                <div className="space-y-3">
                  <div
                    onClick={() => galleryInputRef.current?.click()}
                    className="border-2 border-dashed border-emerald-500/40 hover:border-emerald-500/70 rounded-3xl p-5 flex flex-col items-center justify-center text-center cursor-pointer bg-emerald-500/5 hover:bg-emerald-500/10 transition-all space-y-3 group"
                  >
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-500/30 to-teal-500/20 border border-emerald-500/40 flex items-center justify-center text-3xl group-hover:scale-110 transition-transform shadow-lg shadow-emerald-500/10">
                      📸
                    </div>
                    <div>
                      <div className="text-base font-black text-white">
                        Анализ блюда по фото
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 max-w-xs leading-relaxed">
                        Сделайте фото тарелки или загрузите из галереи — нейросеть определит блюдо и рассчитает КБЖУ
                      </p>
                    </div>

                    {/* Dual Action Buttons: Camera and Gallery */}
                    <div className="grid grid-cols-2 gap-2.5 w-full pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerHaptic('light');
                          cameraInputRef.current?.click();
                        }}
                        className="py-3 px-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/30 active:scale-95 transition flex items-center justify-center space-x-1.5 cursor-pointer"
                      >
                        <span className="text-base">📸</span>
                        <span>Камера</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerHaptic('light');
                          galleryInputRef.current?.click();
                        }}
                        className="py-3 px-3 rounded-2xl bg-[#1e2025] hover:bg-[#25282f] text-white border border-white/10 font-bold text-xs uppercase tracking-wider active:scale-95 transition flex items-center justify-center space-x-1.5 cursor-pointer"
                      >
                        <span className="text-base">🖼️</span>
                        <span>Галерея</span>
                      </button>
                    </div>

                    {/* Optional User Hint Input */}
                    <div 
                      onClick={(e) => e.stopPropagation()}
                      className="w-full bg-[#121316] border border-white/5 rounded-2xl p-2.5 text-left space-y-1 mt-1"
                    >
                      <div className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider flex items-center justify-between">
                        <span>✏️ Подсказка (необязательно)</span>
                        <span className="text-[9px] text-emerald-400 font-mono">для ИИ</span>
                      </div>
                      <input 
                        type="text" 
                        value={userHint} 
                        onChange={(e) => setUserHint(e.target.value)} 
                        placeholder="например: половинка огурца, без сахара..." 
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500" 
                      />
                    </div>
                  </div>
                </div>
              ) : (
                /* Image Preview with Scanning Animation */
                <div className="space-y-3">
                  <div className="relative w-full h-48 rounded-2xl overflow-hidden border border-white/10 bg-black">
                    <img 
                      src={photoPreview} 
                      alt="Food" 
                      className="w-full h-full object-cover" 
                    />
                    {isScanning && (
                      <div className="absolute inset-0 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center space-y-2.5 z-20 animate-in fade-in duration-200">
                        <div className="w-10 h-10 border-3 border-emerald-400 border-t-transparent rounded-full animate-spin shadow-lg shadow-emerald-500/20" />
                        <div className="text-center px-4">
                          <div className="text-xs font-black text-emerald-400 uppercase tracking-wider animate-pulse">
                            Gemini Vision ИИ анализирует фото...
                          </div>
                          <div className="text-[10px] text-zinc-400 mt-0.5">
                            Определяем продукт, вес порции и КБЖУ
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="absolute top-2 right-2 flex items-center space-x-1.5 z-10">
                      <button
                        type="button"
                        onClick={resetPhotoState}
                        className="px-2.5 py-1 rounded-xl bg-black/80 hover:bg-black text-white text-xs font-bold border border-white/20 hover:border-white/40 flex items-center space-x-1 cursor-pointer shadow-lg active:scale-95 transition"
                      >
                        <span>🔄</span>
                        <span>Сменить фото</span>
                      </button>
                      <button
                        type="button"
                        onClick={resetPhotoState}
                        className="w-7 h-7 rounded-xl bg-black/80 hover:bg-rose-600 text-zinc-300 hover:text-white text-xs font-black border border-white/20 flex items-center justify-center cursor-pointer shadow-lg active:scale-95 transition"
                        title="Удалить фото"
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  {/* Quick Re-take / New Photo Actions */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        cameraInputRef.current?.click();
                      }}
                      className="py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white border border-white/10 font-bold text-xs flex items-center justify-center space-x-1.5 active:scale-95 transition cursor-pointer"
                    >
                      <span>📸</span>
                      <span>Новое фото</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        galleryInputRef.current?.click();
                      }}
                      className="py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white border border-white/10 font-bold text-xs flex items-center justify-center space-x-1.5 active:scale-95 transition cursor-pointer"
                    >
                      <span>🖼️</span>
                      <span>Из галереи</span>
                    </button>
                  </div>

                  {/* Recognition Result */}
                  {analysisResult && (
                    <div className="bg-[#121316] border border-emerald-500/30 rounded-2xl p-3.5 space-y-3 shadow-lg">
                      <div>
                        <div className="flex items-center justify-between pb-0.5">
                          <div className="text-[10px] uppercase font-bold text-emerald-400 tracking-wider font-mono">
                            Распознанное блюдо:
                          </div>
                          {analysisResult.source === 'gemini_vision' && (
                            <span className="text-[9.5px] font-mono font-bold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full flex items-center space-x-1">
                              <span>⚡ Gemini Vision ИИ</span>
                              <span>·</span>
                              <span>{Math.round((analysisResult.confidence || 0.96) * 100)}%</span>
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={customDishName}
                          onChange={(e) => setCustomDishName(e.target.value)}
                          className="w-full bg-transparent text-base font-black text-white border-b border-white/10 pb-1 mt-0.5 focus:outline-none focus:border-emerald-400"
                        />
                      </div>

                      {/* Empty tableware / non-food notification banner */}
                      {(analysisResult.portion_grams === 0 || analysisResult.detected_dish?.toLowerCase().includes('пуст')) && (
                        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 text-xs text-amber-300 flex items-start space-x-2">
                          <span className="text-base shrink-0">ℹ️</span>
                          <div className="text-[11px] leading-snug">
                            Определена <strong>пустая посуда</strong> или нет готового блюда. Если в чашке был напиток, вы можете скорректировать название выше (например, <em>«Кофе американо»</em>) или сфотографировать еду.
                          </div>
                        </div>
                      )}

                      {/* Portion Selector with Exact Manual Input & Step Controls */}
                      <div className="bg-black/30 border border-white/10 rounded-2xl p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-zinc-300 uppercase tracking-wider text-[11px] flex items-center space-x-1.5">
                            <span>⚖️</span>
                            <span>Вес порции (ввод вручную):</span>
                          </span>
                          <span className="text-[10px] text-emerald-400 font-mono font-bold">
                            ИИ: {basePhotoGrams}г
                          </span>
                        </div>

                        {/* Interactive Gram Input with -/+ Steppers */}
                        <div className="flex items-center justify-between bg-black/50 border border-white/10 rounded-xl p-1.5">
                          <div className="flex items-center space-x-1">
                            <button
                              type="button"
                              onClick={() => handleAdjustPhotoPortion(-50)}
                              className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 text-zinc-300 hover:text-white font-bold text-xs flex items-center justify-center active:scale-90 transition cursor-pointer"
                              title="Уменьшить на 50г"
                            >
                              -50
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdjustPhotoPortion(-25)}
                              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white font-black text-sm flex items-center justify-center active:scale-90 transition cursor-pointer"
                              title="Уменьшить на 25г"
                            >
                              -
                            </button>
                          </div>

                          <div className="flex items-baseline space-x-1">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={portionGrams}
                              onFocus={(e) => e.target.select()}
                              onClick={(e) => e.target.select()}
                              onChange={(e) => handlePhotoPortionChange(cleanNumericInput(e.target.value, false))}
                              onBlur={() => {
                                if (portionGrams === '' || portionGrams === null || portionGrams === undefined) {
                                  handlePhotoPortionChange(basePhotoGrams || 150);
                                }
                              }}
                              placeholder="0"
                              className="w-20 text-center bg-transparent text-xl font-black font-mono text-emerald-400 focus:outline-none"
                            />
                            <span className="text-xs font-mono font-bold text-zinc-400">г</span>
                          </div>

                          <div className="flex items-center space-x-1">
                            <button
                              type="button"
                              onClick={() => handleAdjustPhotoPortion(25)}
                              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white font-black text-sm flex items-center justify-center active:scale-90 transition cursor-pointer"
                              title="Увеличить на 25г"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdjustPhotoPortion(50)}
                              className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 text-zinc-300 hover:text-white font-bold text-xs flex items-center justify-center active:scale-90 transition cursor-pointer"
                              title="Увеличить на 50г"
                            >
                              +50
                            </button>
                          </div>
                        </div>

                        {/* Quick Presets based on AI portion */}
                        <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                          {[
                            { label: '0.5×', g: Math.max(25, Math.round(basePhotoGrams * 0.5)) },
                            { label: '1× (ИИ)', g: basePhotoGrams },
                            { label: '1.5×', g: Math.round(basePhotoGrams * 1.5) },
                            { label: '2×', g: Math.round(basePhotoGrams * 2) }
                          ].map(item => {
                            const isSelected = (parseFloat(portionGrams) || 0) === item.g;
                            return (
                              <button
                                key={item.label}
                                type="button"
                                onClick={() => { triggerHaptic('light'); handlePhotoPortionChange(item.g); }}
                                className={`py-1.5 rounded-xl font-mono text-xs font-bold transition active:scale-95 cursor-pointer flex flex-col items-center justify-center ${
                                  isSelected
                                    ? 'bg-emerald-500 text-gym-950 font-black shadow-md shadow-emerald-500/30'
                                    : 'bg-white/5 hover:bg-white/10 text-zinc-300'
                                }`}
                              >
                                <span className="text-[10px] leading-none opacity-80">{item.label}</span>
                                <span className="text-xs font-black leading-tight mt-0.5">{item.g}г</span>
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[9.5px] text-zinc-400 leading-tight">
                          💡 Вы можете нажать на граммы и <strong>ввести точный вес с весов</strong> — КБЖУ пересчитаются автоматически.
                        </p>
                      </div>

                      {/* Calculated Macros Cards */}
                      <div className="grid grid-cols-4 gap-2 pt-1 text-center font-mono">
                        <div className="bg-black/40 border border-white/5 p-2 rounded-xl">
                          <div className="text-[9px] text-[#fc4c02] font-bold uppercase">Калории</div>
                          <div className="text-sm font-black text-white mt-0.5">{currentCalcKcal}</div>
                        </div>
                        <div className="bg-black/40 border border-white/5 p-2 rounded-xl">
                          <div className="text-[9px] text-emerald-400 font-bold uppercase">Белки</div>
                          <div className="text-sm font-black text-white mt-0.5">{currentCalcP}г</div>
                        </div>
                        <div className="bg-black/40 border border-white/5 p-2 rounded-xl">
                          <div className="text-[9px] text-amber-400 font-bold uppercase">Жиры</div>
                          <div className="text-sm font-black text-white mt-0.5">{currentCalcF}г</div>
                        </div>
                        <div className="bg-black/40 border border-white/5 p-2 rounded-xl">
                          <div className="text-[9px] text-sky-400 font-bold uppercase">Углеводы</div>
                          <div className="text-sm font-black text-white mt-0.5">{currentCalcC}г</div>
                        </div>
                      </div>

                      {/* Photo Ingredients Manager */}
                      <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10.5px] font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wide">
                            🍲 Состав блюда (ингредиенты)
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-mono">
                            {photoIngredients.length} {photoIngredients.length === 1 ? 'ингредиент' : 'ингредиентов'}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                          Убирайте лишнее или добавляйте то, что есть в блюде (например, в супе: убрать лапшу, добавить сметану)
                        </p>

                        <div className="flex flex-wrap gap-1.5 min-h-[32px] p-2 bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-xl">
                          {photoIngredients.length === 0 ? (
                            <span className="text-[11px] text-slate-400 dark:text-zinc-500 italic py-0.5">
                              Состав пока пуст. Добавьте ингредиенты ниже:
                            </span>
                          ) : (
                            photoIngredients.map((ing, idx) => {
                              const title = typeof ing === 'string' ? ing : (ing.name || '');
                              return (
                                <span 
                                  key={idx}
                                  className="inline-flex items-center space-x-1.5 text-xs bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] text-slate-800 dark:text-zinc-200 px-2.5 py-1 rounded-xl shadow-xs"
                                >
                                  <span className="font-medium">{title}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleRemovePhotoIngredient(idx)}
                                    className="text-slate-400 hover:text-rose-500 font-black text-xs ml-0.5 transition cursor-pointer"
                                    title="Убрать ингредиент"
                                  >
                                    ✕
                                  </button>
                                </span>
                              );
                            })
                          )}
                        </div>

                        <div className="flex space-x-1.5 pt-0.5">
                          <input 
                            type="text" 
                            value={newPhotoIng}
                            onChange={(e) => setNewPhotoIng(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddPhotoIngredient(); } }}
                            placeholder="Добавить ингредиент (например, сметана, сухарики)..."
                            className="flex-1 bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-white placeholder-slate-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                          />
                          <button
                            type="button"
                            onClick={handleAddPhotoIngredient}
                            disabled={!newPhotoIng.trim()}
                            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-gym-950 font-black text-xs active:scale-95 transition cursor-pointer disabled:cursor-not-allowed shrink-0"
                          >
                            + Добавить
                          </button>
                        </div>
                      </div>

                      {/* Alternatives */}
                      {analysisResult.alternatives?.length > 0 && (
                        <div>
                          <div className="text-[10px] text-zinc-400 mb-1">
                            Ошиблись? Выберите из похожих блюд:
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {analysisResult.alternatives.map((alt) => (
                              <button
                                key={alt.id}
                                type="button"
                                onClick={() => handleSelectAlternative(alt)}
                                className="text-[10px] bg-white/5 hover:bg-white/10 text-zinc-300 px-2 py-1 rounded-lg border border-white/10 active:scale-95 transition cursor-pointer"
                              >
                                {alt.name.split('(')[0]}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Save Button */}
                      <button
                        type="button"
                        onClick={handleSaveMeal}
                        className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-black text-sm uppercase tracking-wider shadow-lg shadow-emerald-500/30 active:scale-98 transition flex items-center justify-center space-x-1.5 cursor-pointer"
                      >
                        <span>✓</span>
                        <span>Записать в дневник питания</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'quick' && (() => {
            const displayRecipes = (recipesList && recipesList.length > 0) ? recipesList : QUICK_FOODS.map(q => ({
              ...q,
              id: q.name,
              category: 'all',
              category_label: 'Популярное',
              ingredients: []
            }));

            const filteredRecipes = displayRecipes.filter(r => {
              if (selectedRecipeCategory !== 'all') {
                if (r.category && r.category !== selectedRecipeCategory) return false;
              }
              if (recipeQuery.trim()) {
                const qLower = recipeQuery.toLowerCase().trim();
                const nameMatch = (r.name || '').toLowerCase().includes(qLower);
                const kwMatch = Array.isArray(r.keywords) && r.keywords.some(k => k.toLowerCase().includes(qLower));
                const ingMatch = Array.isArray(r.ingredients) && r.ingredients.some(i => (typeof i === 'string' ? i : i.name || '').toLowerCase().includes(qLower));
                if (!nameMatch && !kwMatch && !ingMatch) return false;
              }
              return true;
            });

            return (
              <div className="space-y-3">
                {/* Search Bar */}
                <div className="relative">
                  <input
                    type="text"
                    value={recipeQuery}
                    onChange={(e) => setRecipeQuery(e.target.value)}
                    placeholder="Поиск по рецептам Onlyfits (сырники, боул, чиа)..."
                    className="w-full bg-[#121316] border border-white/10 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition"
                  />
                  {recipeQuery && (
                    <button
                      type="button"
                      onClick={() => setRecipeQuery('')}
                      className="absolute right-3 top-2.5 text-zinc-500 hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* Category Pills */}
                <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 no-scrollbar text-[11px]">
                  {[
                    { id: 'all', label: `Все (${displayRecipes.length})` },
                    { id: 'breakfast', label: '🍳 Завтраки' },
                    { id: 'main', label: '🍗 Горячее' },
                    { id: 'salad', label: '🥗 Салаты' },
                    { id: 'soup', label: '🍲 Супы' },
                    { id: 'snack', label: '🥜 Снеки' }
                  ].map(cat => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => { setSelectedRecipeCategory(cat.id); triggerHaptic('light'); }}
                      className={`px-3 py-1.5 rounded-xl whitespace-nowrap font-bold transition cursor-pointer ${
                        selectedRecipeCategory === cat.id
                          ? 'bg-emerald-500 text-gym-950 font-black shadow-sm'
                          : 'bg-white/5 hover:bg-white/10 text-zinc-300'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* Recipe Count & Loader */}
                <div className="flex items-center justify-between text-[11px] text-zinc-400 px-0.5">
                  <span>Найдено блюд: <strong className="text-white font-mono">{filteredRecipes.length}</strong></span>
                  {isLoadingRecipes && <span className="text-emerald-400 animate-pulse font-bold">Обновление...</span>}
                </div>

                {/* Recipes Cards List */}
                {filteredRecipes.length === 0 ? (
                  <div className="py-8 text-center text-zinc-500 text-xs">
                    Ничего не найдено по запросу «{recipeQuery}». Попробуйте другое название.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredRecipes.map((recipe, idx) => (
                      <div
                        key={recipe.id || idx}
                        className="bg-[#121316] border border-white/5 hover:border-emerald-500/40 p-3 rounded-2xl flex flex-col space-y-2 transition shadow-sm"
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                            <span className="text-2xl shrink-0 p-1.5 rounded-xl bg-white/5 border border-white/5">
                              {recipe.icon || '🥗'}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-black text-white leading-tight">
                                {recipe.name}
                              </div>
                              <div className="text-[10px] text-zinc-400 font-mono mt-1 flex items-center space-x-1.5 flex-wrap">
                                <span className="text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded-md">
                                  {recipe.portion_grams}г
                                </span>
                                <span>·</span>
                                <span className="text-[#fc4c02] font-black">
                                  {recipe.calories} ккал
                                </span>
                                <span>·</span>
                                <span>Б: <strong className="text-zinc-200">{recipe.protein}г</strong></span>
                                <span>Ж: <strong className="text-zinc-200">{recipe.fat}г</strong></span>
                                <span>У: <strong className="text-zinc-200">{recipe.carbs}г</strong></span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Ingredients preview if available */}
                        {Array.isArray(recipe.ingredients) && recipe.ingredients.length > 0 && (
                          <div className="text-[10px] text-zinc-500 line-clamp-1 bg-black/30 px-2 py-1 rounded-lg">
                            🛒 {recipe.ingredients.map(i => typeof i === 'string' ? i : i.name).join(' · ')}
                          </div>
                        )}

                        {/* Action buttons */}
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/5">
                          <button
                            type="button"
                            onClick={() => handleCustomizeRecipe(recipe)}
                            className="py-1.5 px-2 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 font-bold text-[11px] flex items-center justify-center space-x-1 cursor-pointer transition active:scale-95"
                          >
                            <span>⚖️ Настроить вес</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickAdd(recipe)}
                            className="py-1.5 px-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-gym-950 font-black text-[11px] flex items-center justify-center space-x-1 cursor-pointer transition active:scale-95 shadow-md shadow-emerald-500/20"
                          >
                            <span>✓ Записать</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {activeTab === 'history' && (
            <div className="space-y-2">
              {todayMeals.length === 0 ? (
                <div className="py-8 text-center text-slate-500 dark:text-zinc-500 text-xs">
                  Сегодня пока нет записей приемов пищи.
                </div>
              ) : (
                todayMeals.map((meal) => (
                  <div
                    key={meal.id}
                    className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] p-3 rounded-2xl flex items-center justify-between"
                  >
                    <div className="min-w-0 pr-2 flex-1 space-y-1">
                      <div className="text-xs font-black text-slate-800 dark:text-white truncate">{meal.meal_name}</div>
                      <div className="text-[10px] text-slate-500 dark:text-zinc-400 font-mono mt-0.5">
                        {meal.portion_grams || 100}г · {Math.round(meal.calories)} ккал (Б:{meal.protein}г · Ж:{meal.fat}г · У:{meal.carbs}г)
                      </div>
                      {Array.isArray(meal.ingredients) && meal.ingredients.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {meal.ingredients.map((ing, iIdx) => {
                            const title = typeof ing === 'string' ? ing : ing?.name;
                            if (!title) return null;
                            return (
                              <span key={iIdx} className="text-[9.5px] bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-zinc-300 px-2 py-0.5 rounded-md font-sans">
                                {title}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center space-x-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleQuickAddPortionToMeal(meal)}
                        className="px-2 py-1 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-black active:scale-90 transition cursor-pointer"
                        title="Добавить еще одну порцию этого блюда"
                      >
                        +1 порц.
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMeal(meal)}
                        className="w-8 h-8 rounded-xl bg-[var(--neu-surface)] hover:bg-slate-200 dark:hover:bg-white/10 border border-[var(--neu-border-subtle)] text-slate-700 dark:text-zinc-300 flex items-center justify-center text-xs active:scale-90 transition cursor-pointer"
                        title="Редактировать порцию, КБЖУ и состав"
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMeal(meal.id)}
                        className="w-8 h-8 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/20 flex items-center justify-center text-xs transition cursor-pointer active:scale-90"
                        title="Удалить"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Edit Meal Modal for editing grams, KBJU, composition */}
      {editingMeal && (
        <EditMealModal
          meal={editingMeal}
          isOpen={!!editingMeal}
          onClose={() => setEditingMeal(null)}
          onSave={handleUpdateMeal}
          onDelete={handleDeleteMeal}
        />
      )}
    </div>
  );

  return typeof ReactDOM !== 'undefined' && ReactDOM.createPortal
    ? ReactDOM.createPortal(modalContent, document.body)
    : modalContent;
}

// 6. Circular Streak Dial Widget (Accurate Calculation + Interactive Details)
function NeuStreakDialWidget({ workouts = [], onNavigateTab }) {
  const [showModal, setShowModal] = useState(false);

  const stats = useMemo(() => {
    if (!workouts || workouts.length === 0) {
      return { streakWorkouts: 0, totalWorkouts: 0, totalVolume: 0 };
    }

    const now = new Date();
    const validWorkouts = workouts
      .map(w => ({ ...w, _parsedDate: parseSafeDate(w.start_time) }))
      .filter(w => w._parsedDate !== null)
      .sort((a, b) => b._parsedDate.getTime() - a._parsedDate.getTime());

    let streakWorkouts = 0;
    if (validWorkouts.length > 0) {
      const lastWorkout = validWorkouts[0];
      const msSinceLast = now.getTime() - lastWorkout._parsedDate.getTime();
      const daysSinceLast = msSinceLast / (1000 * 60 * 60 * 24);

      if (daysSinceLast <= 8.5) {
        streakWorkouts = 1;
        for (let i = 1; i < validWorkouts.length; i++) {
          const prevW = validWorkouts[i - 1];
          const currW = validWorkouts[i];
          const gapDays = (prevW._parsedDate.getTime() - currW._parsedDate.getTime()) / (1000 * 60 * 60 * 24);
          if (gapDays <= 8.5) {
            streakWorkouts++;
          } else {
            break;
          }
        }
      }
    }

    const totalVolume = workouts.reduce((sum, w) => sum + (parseFloat(w.total_volume) || 0), 0);

    return {
      streakWorkouts,
      totalWorkouts: workouts.length,
      totalVolume: Math.round(totalVolume)
    };
  }, [workouts]);

  const displayStreak = stats.streakWorkouts;

  return (
    <>
      <div 
        onClick={() => setShowModal(true)}
        className="neu-flat rounded-3xl p-3 flex flex-col items-center justify-center space-y-1.5 h-full text-center cursor-pointer active:scale-95 transition-all group"
        title="Нажмите для статистики серии"
      >
        {/* Circular Dial with outer bezel */}
        <div className="relative w-16 h-16 rounded-full neu-flat flex items-center justify-center p-1.5 transition-transform group-hover:scale-105">
          <div className="absolute inset-1 rounded-full border border-dashed border-slate-400/40" />
          <div className="w-12 h-12 rounded-full neu-dial flex flex-col items-center justify-center text-white z-10 shadow-inner">
            <span className="font-digital text-sm font-black leading-none text-slate-800 dark:text-white">
              {displayStreak}
            </span>
            <span className="text-[7px] uppercase tracking-wider opacity-80 font-sans mt-0.5 text-slate-600 dark:text-slate-300">
              {displayStreak > 0 ? getPluralWorkouts(displayStreak).slice(0, 4) + '.' : 'дней'}
            </span>
          </div>
        </div>

        <div className="text-[9px] font-mono font-bold text-slate-500 dark:text-slate-400 leading-tight text-center">
          <div>Серия: <strong className="text-slate-800 dark:text-slate-100">{displayStreak}</strong> {displayStreak === 1 ? 'трен.' : 'трен.'}</div>
          <div className="text-[8px] opacity-75 mt-0.5">Всего: {stats.totalWorkouts}</div>
        </div>
      </div>

      {/* Streak Info Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="neu-flat rounded-3xl p-5 max-w-xs w-full space-y-4 shadow-2xl border border-slate-200/50 dark:border-white/10">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className="text-xl">🔥</span>
                <h3 className="text-sm font-black text-slate-800 dark:text-white uppercase tracking-wider">
                  Серия тренировок
                </h3>
              </div>
              <button 
                onClick={() => setShowModal(false)}
                className="w-7 h-7 rounded-full neu-btn flex items-center justify-center text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="neu-inset rounded-2xl p-3 flex justify-between items-center">
                <span className="text-slate-500 dark:text-slate-400">Текущая серия:</span>
                <span className="font-black text-amber-500 text-sm">
                  {stats.streakWorkouts} {getPluralWorkouts(stats.streakWorkouts)}
                </span>
              </div>
              <div className="neu-inset rounded-2xl p-3 flex justify-between items-center">
                <span className="text-slate-500 dark:text-slate-400">Всего тренировок:</span>
                <span className="font-black text-slate-800 dark:text-white text-sm">
                  {stats.totalWorkouts}
                </span>
              </div>
              {stats.totalVolume > 0 && (
                <div className="neu-inset rounded-2xl p-3 flex justify-between items-center">
                  <span className="text-slate-500 dark:text-slate-400">Общий тоннаж:</span>
                  <span className="font-black text-emerald-500 text-sm">
                    {stats.totalVolume.toLocaleString('ru-RU')} кг
                  </span>
                </div>
              )}
            </div>

            <p className="text-[10px] text-slate-500 dark:text-slate-400 text-center leading-relaxed">
              Серия не сгорает, если интервал между тренировками не превышает 7 дней.
            </p>

            {onNavigateTab && (
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  onNavigateTab('analytics');
                }}
                className="w-full py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-md transition active:scale-95"
              >
                Открыть подробный анализ →
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

// 7. Dark Contrast Split Menu (Files / Contacts / Themes style)
function NeuSplitMenu({ onSelectDay, currentDayType }) {
  const items = [
    { type: 'push', title: 'День 1: Push (Жим)', icon: '🟢', bgIcon: 'bg-emerald-500/20 text-emerald-500' },
    { type: 'pull', title: 'День 2: Pull (Тяга)', icon: '🔵', bgIcon: 'bg-sky-500/20 text-sky-500' },
    { type: 'legs', title: 'День 3: Legs (Ноги)', icon: '🟠', bgIcon: 'bg-amber-500/20 text-amber-500' },
  ];

  return (
    <div className="neu-flat rounded-3xl p-3 space-y-2">
      <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">
        Сплит тренировок
      </div>
      <div className="space-y-1.5">
        {items.map(item => {
          const isSelected = currentDayType === item.type;
          return (
            <button
              key={item.type}
              type="button"
              onClick={() => onSelectDay && onSelectDay(item.type)}
              className={`w-full py-2.5 px-3 rounded-2xl flex items-center justify-between text-left transition-all active:scale-98 cursor-pointer ${
                isSelected 
                  ? 'neu-inset bg-emerald-500/10 dark:bg-emerald-500/20 border border-emerald-500/40 text-emerald-800 dark:text-emerald-300 font-bold' 
                  : 'neu-btn text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-300/40 dark:border-white/10'
              }`}
            >
              <div className="flex items-center space-x-2">
                <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${item.bgIcon}`}>
                  {item.icon}
                </span>
                <span className={`text-xs font-bold tracking-wide ${isSelected ? 'text-emerald-800 dark:text-emerald-200' : 'text-slate-800 dark:text-slate-100'}`}>
                  {item.title}
                </span>
              </div>
              <span className={`text-[9px] font-mono font-semibold ${isSelected ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                {isSelected ? '✓ Выбран' : 'Выбрать →'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 8. Interactive Weekly Norm & 7-Day Habit Tracker
function NeuWeeklyNormWidget({ workouts = [] }) {
  const [weeklyGoal, setWeeklyGoal] = useState(() => {
    try {
      const saved = localStorage.getItem('gym_tracker_weekly_goal');
      return saved ? parseInt(saved, 10) : 3;
    } catch (e) {
      return 3;
    }
  });

  const [showGoalModal, setShowGoalModal] = useState(false);

  // Compute 7 days of current week (Monday to Sunday) and which days have workouts
  const weekData = useMemo(() => {
    const now = new Date();
    // Monday is index 0
    const dayOfWeek = (now.getDay() + 6) % 7;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek);

    const dayLabels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    // Set of date strings YYYY-MM-DD for completed workouts
    const workoutDates = new Set();
    (workouts || []).forEach(w => {
      const d = parseSafeDate(w.start_time);
      if (d) {
        const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        workoutDates.add(dStr);
      }
    });

    const days = [];
    let completedCount = 0;

    for (let i = 0; i < 7; i++) {
      const curDate = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      const curStr = `${curDate.getFullYear()}-${String(curDate.getMonth() + 1).padStart(2, '0')}-${String(curDate.getDate()).padStart(2, '0')}`;
      const hasWorkout = workoutDates.has(curStr);
      const isToday = curStr === todayStr;
      const isFuture = curDate.getTime() > now.getTime() && !isToday;

      if (hasWorkout) {
        completedCount++;
      }

      days.push({
        label: dayLabels[i],
        dateStr: curStr,
        dayNum: curDate.getDate(),
        hasWorkout,
        isToday,
        isFuture
      });
    }

    return { days, completedCount };
  }, [workouts]);

  const updateGoal = (newGoal) => {
    triggerHaptic('light');
    setWeeklyGoal(newGoal);
    try {
      localStorage.setItem('gym_tracker_weekly_goal', String(newGoal));
    } catch (e) {}
    setShowGoalModal(false);
  };

  const isGoalReached = weekData.completedCount >= weeklyGoal;

  return (
    <>
      <div 
        onClick={() => setShowGoalModal(true)}
        className="neu-flat rounded-3xl p-3 space-y-2.5 transition-all cursor-pointer group shadow-lg"
        title="Нажмите для настройки цели на неделю"
      >
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center space-x-1.5">
            <span className="text-xs">📅</span>
            <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Недельная норма
            </span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${
              isGoalReached 
                ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-black' 
                : 'text-slate-800 dark:text-slate-200'
            }`}>
              {isGoalReached ? `✓ ${weekData.completedCount} / ${weeklyGoal} выполнено!` : `${weekData.completedCount} / ${weeklyGoal} трен.`}
            </span>
          </div>
        </div>

        {/* 7-Day Tactile Segmented Bar */}
        <div className="neu-inset rounded-2xl p-1.5 grid grid-cols-7 gap-1">
          {weekData.days.map((d, idx) => {
            return (
              <div
                key={idx}
                className={`py-1 px-0.5 rounded-xl flex flex-col items-center justify-center transition-all ${
                  d.hasWorkout
                    ? 'bg-emerald-500 text-white font-black shadow-sm'
                    : d.isToday
                    ? 'neu-btn ring-2 ring-sky-400/60 font-bold text-sky-600 dark:text-sky-400'
                    : 'text-slate-400 dark:text-slate-500 opacity-60'
                }`}
              >
                <span className="text-[9px] font-mono uppercase">{d.label}</span>
                <span className="text-[10px] font-bold mt-0.5">
                  {d.hasWorkout ? '✓' : d.dayNum}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Goal Adjustment Modal */}
      {showGoalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="neu-flat rounded-3xl p-5 max-w-xs w-full space-y-4 shadow-2xl border border-slate-200/50 dark:border-white/10">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className="text-xl">🎯</span>
                <h3 className="text-sm font-black text-slate-800 dark:text-white uppercase tracking-wider">
                  Цель на неделю
                </h3>
              </div>
              <button 
                onClick={() => setShowGoalModal(false)}
                className="w-7 h-7 rounded-full neu-btn flex items-center justify-center text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
              Выберите, сколько тренировок вы планируете выполнять каждую неделю:
            </p>

            <div className="grid grid-cols-4 gap-2">
              {[2, 3, 4, 5].map(g => (
                <button
                  key={g}
                  type="button"
                  onClick={() => updateGoal(g)}
                  className={`py-3 rounded-2xl font-black text-sm transition-all active:scale-95 flex flex-col items-center justify-center ${
                    weeklyGoal === g
                      ? 'bg-emerald-500 text-white shadow-md'
                      : 'neu-btn text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span>{g}</span>
                  <span className="text-[8px] font-mono font-medium opacity-80 mt-0.5">трен.</span>
                </button>
              ))}
            </div>

            <div className="neu-inset rounded-2xl p-3 text-xs text-center text-slate-600 dark:text-slate-300">
              На этой неделе выполнено: <strong className="text-emerald-500 font-bold">{weekData.completedCount}</strong> из <strong className="font-bold">{weeklyGoal}</strong>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const categoryColors = {
  'Грудь': 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  'Спина': 'bg-sky-500/10 text-sky-400 border-sky-500/20',
  'Плечи': 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  'Руки': 'bg-purple-500/10 text-purple-400 border-purple-500/20',
  'Трицепс': 'bg-violet-500/10 text-violet-400 border-violet-500/20',
  'Ноги': 'bg-rose-500/10 text-rose-400 border-rose-500/20',
  'Пресс': 'bg-teal-500/10 text-teal-400 border-teal-500/20',
  'Базовые': 'bg-slate-500/10 text-slate-300 border-slate-500/20'
};


// ==========================================
// 🔔 WEB AUDIO API CHIME (OFFLINE SOUND)
// ==========================================
function playChimeSound() {
  try {
    if (typeof navigator !== 'undefined' && 'audioSession' in navigator) {
      try { navigator.audioSession.type = 'ambient'; } catch (e) {}
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const playTone = (freq, start, duration) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.35, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + duration);
    };

    const t = ctx.currentTime;
    playTone(659.25, t, 0.18);       // E5
    playTone(880.00, t + 0.18, 0.22); // A5
    playTone(1318.51, t + 0.40, 0.45); // E6

    setTimeout(() => {
      try { ctx.close(); } catch (e) {}
    }, 950);
  } catch (e) {
    console.warn('AudioContext sound note:', e);
  }
}

// ==========================================
// 🌟 ONLYFITS PROGRAMS METADATA & SUITE
// ==========================================
const ONLYFITS_PROGRAMS_META = [
  {
    id: "fullbody",
    title: "Onlyfits FullBody 3x",
    subtitle: "Сбалансированное развитие всего тела",
    description: "Флагманская программа Onlyfits для максимальной отдачи при 3 тренировках в неделю.",
    difficulty: "enthusiast",
    difficulty_badge: "🐥 Enthusiast",
    days_count: 3,
    days_label: "3 дня в неделю",
    focus: "Balanced",
    focus_label: "Базовый баланс",
    image: "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0025-a1.gif",
    days: [
      { key: "fullbody_1", day_num: 1, title: "День 1: FullBody A (Базовый)", sub: "Присед · Жим лежа · Блок к груди" },
      { key: "fullbody_2", day_num: 2, title: "День 2: FullBody B (Задняя линия)", sub: "Румынская тяга · Жим под 30° · Тяга в наклоне" },
      { key: "fullbody_3", day_num: 3, title: "День 3: FullBody C (Квадрицепс & Руки)", sub: "Жим ногами · Брусья · Махи дельт" }
    ]
  },
  {
    id: "upper_lower",
    title: "Onlyfits Upper / Lower 4x",
    subtitle: "Классический сплит верх / низ",
    description: "Разделение верха и низа тела для углубленной проработки мышечных групп с оптимальным отдыхом.",
    difficulty: "intermediate",
    difficulty_badge: "🐣 Intermediate",
    days_count: 4,
    days_label: "4 дня в неделю",
    focus: "Balanced",
    focus_label: "Верх / Низ сплит",
    image: "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0047-a1.gif",
    days: [
      { key: "upper_1", day_num: 1, title: "День 1: Upper A (Сила верха)", sub: "Жим лежа · Подтягивания · Армейский жим" },
      { key: "lower_1", day_num: 2, title: "День 2: Lower A (Квадрицепс & Икры)", sub: "Приседания · Выпады · Голень" },
      { key: "upper_2", day_num: 3, title: "День 3: Upper B (Объем & Руки)", sub: "Жим гантелей · Тяга Т-грифа · Брусья" },
      { key: "lower_2", day_num: 4, title: "День 4: Lower B (Задняя поверхность & Ягодицы)", sub: "Румынская тяга · Гакк · Пресс" }
    ]
  },
  {
    id: "ppl",
    title: "Onlyfits Push / Pull / Legs",
    subtitle: "Золотой стандарт гипертрофии",
    description: "Элитное разделение движений на жимовые, тяговые и день ног.",
    difficulty: "advance",
    difficulty_badge: "🦅 Advance",
    days_count: 3,
    days_label: "3 дня в неделю",
    focus: "Balanced",
    focus_label: "PPL Гипертрофия",
    image: "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0033-a1.gif",
    days: [
      { key: "push_ppl", day_num: 1, title: "День 1: Push (Толкай)", sub: "Грудь · Дельты · Трицепс" },
      { key: "pull_ppl", day_num: 2, title: "День 2: Pull (Тяни)", sub: "Спина · Задняя дельта · Бицепс" },
      { key: "legs_ppl", day_num: 3, title: "День 3: Legs (Ноги)", sub: "Квадрицепс · Бицепс бедра · Пресс" }
    ]
  },
  {
    id: "glutes_focus",
    title: "Onlyfits Glutes & Shape",
    subtitle: "Фокус на ягодицы и узкую талию",
    description: "Специализация на нижнюю часть тела с сохранением тонкой талии и красивой осанки.",
    difficulty: "enthusiast",
    difficulty_badge: "🐥 Enthusiast",
    days_count: 3,
    days_label: "3 дня в неделю",
    focus: "Glutes",
    focus_label: "Ягодичный фокус",
    image: "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0043-a1.gif",
    days: [
      { key: "glutes_1", day_num: 1, title: "День 1: Ягодицы & Бицепс бедра", sub: "Мост · Румынская тяга" },
      { key: "glutes_2", day_num: 2, title: "День 2: Верх & Осанка / Талия", sub: "Спина · Дельты · Кор" },
      { key: "glutes_3", day_num: 3, title: "День 3: Ягодицы & Квадрицепс", sub: "Гакк-присед · Выпады" }
    ]
  },
  {
    id: "home",
    title: "Onlyfits Home",
    subtitle: "Домашние тренировки с гантелями",
    description: "Эффективная программа для дома или путешествий с минимальным инвентарем.",
    difficulty: "beginner",
    difficulty_badge: "🪺 Beginner",
    days_count: 3,
    days_label: "3 дня в неделю",
    focus: "Balanced",
    focus_label: "Домашний тренинг",
    image: "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0025-a1.gif",
    days: [
      { key: "home_1", day_num: 1, title: "День 1: Home FullBody A", sub: "Приседания · Отжимания · Кор" },
      { key: "home_2", day_num: 2, title: "День 2: Home FullBody B", sub: "Тяга гантелей · Плечи · Пресс" },
      { key: "home_3", day_num: 3, title: "День 3: Home FullBody C", sub: "Выпады · Руки · Планка" }
    ]
  }
];

// ==========================================
// ⭕ ONLYFITS HEALTH RINGS WIDGET (STEPS, SLEEP, KCAL + APPLE HEALTH)
// ==========================================
function OnlyfitsHealthRingsWidget({ userProfile }) {
  const [showEditModal, setShowEditModal] = useState(false);
  const [activeTab, setActiveTab] = useState('manual'); // 'manual' | 'apple_health'
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [testSyncLoading, setTestSyncLoading] = useState(false);

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const getResolvedUserId = () => {
    return userProfile?.telegram_chat_id || 
           userProfile?.user_id || 
           userProfile?.id || 
           (window.Telegram?.WebApp?.initDataUnsafe?.user?.id) || 
           '591306946';
  };

  const [metrics, setMetrics] = useState(() => {
    try {
      const saved = localStorage.getItem('onlyfits_health_rings_' + todayKey);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      steps: 8420,
      stepsTarget: 10000,
      sleep: 7.5,
      sleepTarget: 8.0,
      activeKcal: 520,
      activeKcalTarget: 600,
      source: 'manual',
      updatedAt: null
    };
  });

  // 🔄 Sync from Server / Apple Health on mount and profile change
  useEffect(() => {
    const uid = getResolvedUserId();
    fetch(`/api/health/today?user_id=${encodeURIComponent(uid)}&date=${todayKey}`)
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data && data.is_synced) {
          const serverMetrics = {
            steps: data.steps,
            stepsTarget: data.steps_target || 10000,
            sleep: data.sleep_hours,
            sleepTarget: data.sleep_target || 8.0,
            activeKcal: data.active_calories,
            activeKcalTarget: data.active_calories_target || 600,
            source: data.source || 'apple_health',
            updatedAt: data.updated_at
          };
          setMetrics(serverMetrics);
          try {
            localStorage.setItem('onlyfits_health_rings_' + todayKey, JSON.stringify(serverMetrics));
          } catch (e) {}
        }
      })
      .catch(() => {});
  }, [userProfile]);

  const [editSteps, setEditSteps] = useState(metrics.steps);
  const [editSleep, setEditSleep] = useState(metrics.sleep);
  const [editActiveKcal, setEditActiveKcal] = useState(metrics.activeKcal);

  const saveMetrics = () => {
    const updated = {
      ...metrics,
      steps: parseInt(editSteps, 10) || 0,
      sleep: parseFloat(editSleep) || 0,
      activeKcal: parseInt(editActiveKcal, 10) || 0,
      source: 'manual',
      updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setMetrics(updated);
    try {
      localStorage.setItem('onlyfits_health_rings_' + todayKey, JSON.stringify(updated));
    } catch (e) {}

    // Send to backend
    const uid = getResolvedUserId();
    fetch('/api/health/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: uid,
        steps: updated.steps,
        sleep_hours: updated.sleep,
        active_calories: updated.activeKcal,
        source: 'manual'
      })
    }).catch(() => {});

    setShowEditModal(false);
  };

  const handleTestAppleHealthSync = () => {
    setTestSyncLoading(true);
    const uid = getResolvedUserId();
    const testSteps = 10450;
    const testSleep = 8.0;
    const testCalories = 620;

    fetch('/api/health/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: uid,
        steps: testSteps,
        sleep_hours: testSleep,
        active_calories: testCalories,
        source: 'apple_health',
        notify: false
      })
    })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        setTestSyncLoading(false);
        if (data && data.data) {
          const d = data.data;
          const updated = {
            steps: d.steps,
            stepsTarget: d.steps_target || 10000,
            sleep: d.sleep_hours,
            sleepTarget: d.sleep_target || 8.0,
            activeKcal: d.active_calories,
            activeKcalTarget: d.active_calories_target || 600,
            source: 'apple_health',
            updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          };
          setMetrics(updated);
          setEditSteps(updated.steps);
          setEditSleep(updated.sleep);
          setEditActiveKcal(updated.activeKcal);
          try {
            localStorage.setItem('onlyfits_health_rings_' + todayKey, JSON.stringify(updated));
          } catch (e) {}
        }
      })
      .catch(() => setTestSyncLoading(false));
  };

  const stepsPct = Math.min(100, Math.round((metrics.steps / (metrics.stepsTarget || 10000)) * 100));
  const sleepPct = Math.min(100, Math.round((metrics.sleep / (metrics.sleepTarget || 8.0)) * 100));
  const activePct = Math.min(100, Math.round((metrics.activeKcal / (metrics.activeKcalTarget || 600)) * 100));

  const resolvedUid = getResolvedUserId();
  const shortcutWebhookUrl = `${window.location.origin}/api/health/sync?token=${encodeURIComponent(getAuthToken())}`;

  const renderCircle = (pct, color, size = 46, strokeWidth = 4) => {
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (pct / 100) * circumference;
    return (
      <svg width={size} height={size} className="transform -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-white/10"
          fill="transparent"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          fill="transparent"
          className="transition-all duration-700 ease-out"
        />
      </svg>
    );
  };

  return (
    <>
      <div 
        onClick={() => {
          setEditSteps(metrics.steps);
          setEditSleep(metrics.sleep);
          setEditActiveKcal(metrics.activeKcal);
          setShowEditModal(true);
        }}
        className="neu-flat border border-white/10 hover:border-[#fc4c02]/40 rounded-3xl p-3 shadow-xl select-none cursor-pointer group transition-all"
        title="Нажмите для настройки шагов, сна и синхронизации с Apple Health"
      >
        <div className="flex items-center justify-between pb-1.5 border-b border-white/5">
          <div className="flex items-center space-x-1.5">
            <span className="text-xs">⚡</span>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-800 dark:text-zinc-200 font-mono">
              Onlyfits Daily Rings
            </span>
            {metrics.source === 'apple_health' && (
              <span className="inline-flex items-center gap-1 text-[8px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                Apple Health
              </span>
            )}
          </div>
          <span className="text-[9px] font-mono text-[#fc4c02] font-bold">Настроить ⚙️</span>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-2 items-center text-center">
          {/* Steps */}
          <div className="flex flex-col items-center">
            <div className="relative flex items-center justify-center">
              {renderCircle(stepsPct, '#10b981')}
              <span className="absolute text-xs">👟</span>
            </div>
            <div className="mt-1 text-xs font-black font-mono text-slate-900 dark:text-white">
              {metrics.steps >= 1000 ? `${(metrics.steps / 1000).toFixed(1)}k` : metrics.steps}
            </div>
            <div className="text-[9px] uppercase font-bold text-slate-500 dark:text-zinc-400">Шаги</div>
          </div>

          {/* Sleep */}
          <div className="flex flex-col items-center">
            <div className="relative flex items-center justify-center">
              {renderCircle(sleepPct, '#8b5cf6')}
              <span className="absolute text-xs">🌙</span>
            </div>
            <div className="mt-1 text-xs font-black font-mono text-slate-900 dark:text-white">
              {metrics.sleep}ч
            </div>
            <div className="text-[9px] uppercase font-bold text-slate-500 dark:text-zinc-400">Сон</div>
          </div>

          {/* Active Calories */}
          <div className="flex flex-col items-center">
            <div className="relative flex items-center justify-center">
              {renderCircle(activePct, '#fc4c02')}
              <span className="absolute text-xs">🔥</span>
            </div>
            <div className="mt-1 text-xs font-black font-mono text-slate-900 dark:text-white">
              {metrics.activeKcal}
            </div>
            <div className="text-[9px] uppercase font-bold text-slate-500 dark:text-zinc-400">Калории</div>
          </div>
        </div>
      </div>

      {/* Portaled Edit Modal to prevent scroll clipping */}
      {showEditModal && typeof ReactDOM !== 'undefined' && ReactDOM.createPortal(
        <div 
          className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowEditModal(false);
          }}
        >
          <div 
            className="neu-flat border border-slate-200/50 dark:border-white/10 rounded-3xl p-5 max-w-sm w-full shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto relative my-auto animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-white/10">
              <div className="flex items-center space-x-2">
                <span className="text-xl">⭕</span>
                <div>
                  <h3 className="text-sm font-black uppercase tracking-tight text-slate-900 dark:text-white font-sans">
                    Активность & Здоровье
                  </h3>
                  <p className="text-[10px] text-slate-500 dark:text-zinc-400 font-medium">
                    Шаги, сон и калории
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowEditModal(false)} 
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 text-base transition active:scale-90"
              >
                ✕
              </button>
            </div>

            {/* Mode Switcher */}
            <div className="flex p-1 rounded-2xl neu-inset">
              <button
                type="button"
                onClick={() => setActiveTab('manual')}
                className={`flex-1 py-2 text-xs font-black rounded-xl transition-all ${
                  activeTab === 'manual' 
                    ? 'btn-onlyfits-primary text-[#051a10] shadow-md' 
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                ✏️ Ручной ввод
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('apple_health')}
                className={`flex-1 py-2 text-xs font-black rounded-xl transition-all flex items-center justify-center space-x-1 ${
                  activeTab === 'apple_health' 
                    ? 'btn-onlyfits-primary text-[#051a10] shadow-md' 
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>🍏</span>
                <span>Apple Health</span>
              </button>
            </div>

            {activeTab === 'manual' ? (
              <div className="space-y-3.5">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-zinc-300 flex items-center space-x-1 mb-1">
                    <span>👟</span>
                    <span>Шаги за сегодня</span>
                  </label>
                  <input
                    type="number"
                    value={editSteps}
                    onChange={(e) => setEditSteps(e.target.value)}
                    className="w-full bg-white dark:bg-black/30 border border-slate-300 dark:border-white/10 rounded-2xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-[#22e584]"
                    placeholder="напр. 8500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-zinc-300 flex items-center space-x-1 mb-1">
                    <span>🌙</span>
                    <span>Сон (часов)</span>
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={editSleep}
                    onChange={(e) => setEditSleep(e.target.value)}
                    className="w-full bg-white dark:bg-black/30 border border-slate-300 dark:border-white/10 rounded-2xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-[#22e584]"
                    placeholder="напр. 7.5"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-zinc-300 flex items-center space-x-1 mb-1">
                    <span>🔥</span>
                    <span>Активные калории (ккал)</span>
                  </label>
                  <input
                    type="number"
                    value={editActiveKcal}
                    onChange={(e) => setEditActiveKcal(e.target.value)}
                    className="w-full bg-white dark:bg-black/30 border border-slate-300 dark:border-white/10 rounded-2xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-[#22e584]"
                    placeholder="напр. 550"
                  />
                </div>
                <button
                  type="button"
                  onClick={saveMetrics}
                  className="btn-onlyfits-primary w-full py-3 rounded-2xl text-[#051a10] font-black text-xs uppercase tracking-wider shadow-lg active:scale-95 transition cursor-pointer"
                >
                  Сохранить показатели
                </button>
              </div>
            ) : (
              <div className="space-y-3 text-left">
                <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-800 dark:text-emerald-300 text-xs leading-relaxed">
                  <div className="font-black flex items-center space-x-1.5 text-slate-900 dark:text-white mb-1">
                    <span>🍏</span>
                    <span>Автоматическая синхронизация</span>
                  </div>
                  С помощью родного приложения <b>«Команды» (Shortcuts)</b> на iPhone ваши шаги, сон и калории отправляются в Onlyfits автоматически каждое утро и вечер!
                </div>

                {/* Personal Webhook URL */}
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                    Ваш персональный вебхук:
                  </label>
                  <div className="mt-1 flex items-center space-x-1.5 neu-inset p-2 rounded-2xl">
                    <input 
                      readOnly 
                      value={shortcutWebhookUrl} 
                      className="bg-transparent text-[11px] font-mono text-slate-800 dark:text-zinc-200 flex-1 truncate focus:outline-none select-all px-1"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(shortcutWebhookUrl);
                        setCopiedUrl(true);
                        setTimeout(() => setCopiedUrl(false), 2500);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white dark:bg-white/10 hover:bg-slate-50 text-slate-800 dark:text-white font-black text-[11px] whitespace-nowrap active:scale-95 transition shadow-sm cursor-pointer"
                    >
                      {copiedUrl ? '✓ Скопировано' : 'Копировать'}
                    </button>
                  </div>
                </div>

                {/* Quick 3-Step Guide */}
                <div className="space-y-2 text-[11px] text-slate-700 dark:text-zinc-300 neu-inset rounded-2xl p-3.5">
                  <div className="font-black text-[10px] uppercase text-slate-500 dark:text-zinc-400 mb-1">Как настроить за 1 минуту:</div>
                  <div className="flex space-x-2 items-start">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-black flex items-center justify-center shrink-0 text-[10px]">1</span>
                    <span>Откройте <b>«Команды»</b> на iPhone и нажмите <b>+</b> (создать).</span>
                  </div>
                  <div className="flex space-x-2 items-start">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-black flex items-center justify-center shrink-0 text-[10px]">2</span>
                    <span>Добавьте действия «Найти образцы здоровья» (Шаги, Сон, Калории).</span>
                  </div>
                  <div className="flex space-x-2 items-start">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-black flex items-center justify-center shrink-0 text-[10px]">3</span>
                    <span>Добавьте «Получить содержимое URL» с методом POST и вашим вебхуком. Готово!</span>
                  </div>
                </div>

                {/* Test button */}
                <button
                  type="button"
                  onClick={handleTestAppleHealthSync}
                  disabled={testSyncLoading}
                  className="btn-onlyfits-primary w-full py-3 rounded-2xl text-[#051a10] font-black text-xs uppercase tracking-wider shadow-lg active:scale-95 transition flex items-center justify-center space-x-1.5 cursor-pointer disabled:opacity-50"
                >
                  {testSyncLoading ? (
                    <span>Синхронизация...</span>
                  ) : (
                    <>
                      <span>🧪</span>
                      <span>Протестировать отправку (10.4k шагов)</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

// ==========================================
// 🚀 ONLYFITS FLOATING ACTION BUTTON (FAB)
// ==========================================
function OnlyfitsFAB({ onStartWorkout, onOpenNutrition, onOpenMetrics }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      {isOpen && (
        <div 
          onClick={() => setIsOpen(false)} 
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs animate-in fade-in"
        />
      )}

      {isOpen && (
        <div className="fixed bottom-24 right-4 z-50 flex flex-col items-end space-y-2.5 animate-in slide-in-from-bottom-5">
          <button
            onClick={() => { setIsOpen(false); onStartWorkout?.(); }}
            className="flex items-center space-x-2 bg-gradient-to-r from-[#22e584] to-[#10b981] text-black px-3.5 py-2.5 rounded-2xl shadow-xl shadow-[#22e584]/25 font-black text-xs active:scale-95 transition cursor-pointer"
          >
            <span>🏋️ Начать тренировку</span>
          </button>
          <button
            onClick={() => { setIsOpen(false); onOpenNutrition?.('scanner'); }}
            className="flex items-center space-x-2 bg-[#141722] border border-white/15 text-white px-3.5 py-2.5 rounded-2xl shadow-xl font-bold text-xs active:scale-95 transition cursor-pointer"
          >
            <span>🍴 Сканер еды (AI)</span>
          </button>
          <button
            onClick={() => { setIsOpen(false); onOpenMetrics?.(); }}
            className="flex items-center space-x-2 bg-[#141722] border border-white/15 text-white px-3.5 py-2.5 rounded-2xl shadow-xl font-bold text-xs active:scale-95 transition cursor-pointer"
          >
            <span>⚡ Активность & Сон</span>
          </button>
        </div>
      )}

      <button
        onClick={() => {
          try { triggerHaptic('medium'); } catch (e) {}
          setIsOpen(!isOpen);
        }}
        className={`fixed bottom-20 right-4 z-50 w-13 h-13 rounded-full bg-gradient-to-tr from-[#22e584] to-[#10b981] text-black shadow-2xl shadow-[#22e584]/35 flex items-center justify-center font-black text-2xl transition-transform duration-300 active:scale-95 cursor-pointer ${
          isOpen ? 'rotate-45' : ''
        }`}
        title="Быстрые действия"
        aria-label="Быстрые действия"
      >
        +
      </button>
    </>
  );
}

// ==========================================
// 🪜 WARMUP LADDER CALCULATOR LOGIC
// ==========================================
function calculateWarmupLadder(targetWeight, exerciseName = '') {
  const w = parseFloat(targetWeight) || 20;
  const isElbowRehab = (exerciseName || '').toLowerCase().includes('нейтральн') || 
                       (exerciseName || '').toLowerCase().includes('хаммер') ||
                       (exerciseName || '').toLowerCase().includes('локт');
  if (isElbowRehab) {
    return [
      { step: 'P1', label: '🔥 Преактивация: разгибания на блоке с канатом', weight: 5, reps: 20, pct: 'Суставы' },
      { step: 'P2', label: '🔥 Эксцентрика предплечья (гантель 2–4 кг, опускание 3 сек)', weight: 3, reps: 15, pct: 'Сухожилия' },
      { step: 'W1', label: 'Нейтральный жим (разминка): контроль моста и мертвая хватка', weight: Math.max(6, Math.round((w * 0.4) / 2.0) * 2.0), reps: 10, pct: '40%' },
      { step: 'W2', label: 'Подводящий подход к рабочему весу', weight: Math.max(10, Math.round((w * 0.7) / 2.0) * 2.0), reps: 5, pct: '70%' },
      { step: 'Цель', label: 'Целевой рабочий подход', weight: w, reps: 10, pct: '100%', isTarget: true }
    ];
  }
  const isDumbbell = (exerciseName || '').toLowerCase().includes('гантел');
  const barWeight = isDumbbell ? 6 : 20;

  if (w <= barWeight + 5) {
    return [
      { step: 1, label: 'Легкая разминка суставов', weight: Math.max(4, Math.round(w * 0.6)), reps: 10, pct: '60%' },
      { step: 2, label: 'Целевой рабочий вес', weight: w, reps: 10, pct: '100%', isTarget: true }
    ];
  }

  const step1Weight = barWeight;
  const step2Weight = Math.max(barWeight, Math.round((w * 0.5) / 2.5) * 2.5);
  const step3Weight = Math.max(step2Weight + 2.5, Math.round((w * 0.72) / 2.5) * 2.5);
  
  const ladder = [
    { step: 1, label: isDumbbell ? 'Легкие гантели (разминка суставов)' : 'Пустой гриф (разминка суставов)', weight: step1Weight, reps: 12, pct: `${Math.round((step1Weight/w)*100)}%` },
    { step: 2, label: '50% активация волокон', weight: step2Weight, reps: 6, pct: '50%' },
    { step: 3, label: '70–75% нервная адаптация', weight: step3Weight, reps: 3, pct: '75%' }
  ];

  if (w >= 70) {
    const step4Weight = Math.round((w * 0.88) / 2.5) * 2.5;
    if (step4Weight > step3Weight && step4Weight < w) {
      ladder.push({
        step: 4,
        label: '88% подводящий сингл перед базой',
        weight: step4Weight,
        reps: 1,
        pct: '88%'
      });
    }
  }

  ladder.push({
    step: ladder.length + 1,
    label: 'Целевой рабочий подход',
    weight: w,
    reps: 10,
    pct: '100%',
    isTarget: true
  });

  return ladder;
}

// ==========================================
// ⏱️ ADAPTIVE REST TIME CALCULATOR
// ==========================================
function getAdaptiveRestInfo(exerciseName = '', setType = 'normal', reps = 10, userGoal = 'hypertrophy') {
  const name = (exerciseName || '').toLowerCase();
  
  if (setType === 'warmup') {
    return {
      duration: 45,
      reason: 'Разминка суставов (быстрый отдых перед базой)',
      badge: 'РАЗМИНКА 45с',
      type: 'warmup'
    };
  }

  if (setType === 'drop') {
    return {
      duration: 75,
      reason: 'Дропсет завершен (восстановление закисленных волокон)',
      badge: 'ДРОПСЕТ 75с',
      type: 'drop'
    };
  }

  // 1. Heavy Compound Barbell & Legs Movements
  const isHeavyCompound = [
    'приседан', 'станов', 'жим штанги', 'жим ногами', 
    'гакк', 'румынск', 'армейский', 'брусья с весом'
  ].some(k => name.includes(k));

  if (isHeavyCompound) {
    if (userGoal === 'strength' || reps <= 6 || setType === 'failure') {
      return {
        duration: 180,
        reason: 'Тяжелая база (3 мин для полного восстановления ЦНС и креатинфосфата)',
        badge: 'СИЛОВАЯ БАЗА 3 мин',
        type: 'heavy'
      };
    }
    return {
      duration: 150,
      reason: 'Базовое многосуставное (2.5 мин для восстановления пульса и дыхания)',
      badge: 'БАЗА 2.5 мин',
      type: 'heavy'
    };
  }

  // 2. Moderate Compound (Dumbbells, Pulls, Rows, Presses)
  const isModerateCompound = [
    'гантел', 'тяга', 'подтягиван', 'брусья', 'кроссовер', 'жим'
  ].some(k => name.includes(k));

  if (isModerateCompound) {
    if (userGoal === 'strength' || setType === 'failure') {
      return {
        duration: 120,
        reason: 'Умеренная база (2 мин для качественного следующего подхода)',
        badge: 'ТЯГА / ЖИМ 2 мин',
        type: 'moderate'
      };
    }
    return {
      duration: 90,
      reason: 'Рабочий сплит (1.5 мин: баланс гипертрофии и плотности)',
      badge: 'РАБОЧИЙ 90с',
      type: 'moderate'
    };
  }

  // 3. Isolation & Small Muscles (Arms, Shoulders, Calves, Abs)
  if (userGoal === 'fat_loss') {
    return {
      duration: 60,
      reason: 'Изоляция / сушка (высокая метаболическая плотность)',
      badge: 'СУШКА / ПАМП 60с',
      type: 'isolation'
    };
  }

  return {
    duration: 75,
    reason: 'Изоляция и суставы (1 мин 15 сек на восстановление памп-эффекта)',
    badge: 'ИЗОЛЯЦИЯ 75с',
    type: 'isolation'
  };
}

// ==========================================
// 💡 DYNAMIC NEXT SET WEIGHT ADVISOR
// ==========================================
// ==========================================
function calculateNextSetAdvice(currentPlanEx, currentSets = [], userProfile = null) {
  if (!currentPlanEx) return null;

  const exName = currentPlanEx.name || '';
  const targetSets = currentPlanEx.target_sets || 3;
  const targetRepsStr = String(currentPlanEx.target_reps || '8–10');
  
  // Parse min and max target reps
  const cleanReps = targetRepsStr.replace(/\s+/g, '').replace('–', '-');
  const parts = cleanReps.split('-');
  const minReps = parseInt(parts[0], 10) || 8;
  const maxReps = parts.length > 1 ? (parseInt(parts[1], 10) || minReps) : minReps;

  const isBodyweight = isBodyweightExercise(exName);
  const baseRecWeight = (currentPlanEx.recommended_weight !== undefined && currentPlanEx.recommended_weight !== null)
    ? parseFloat(currentPlanEx.recommended_weight)
    : (isBodyweight ? 0 : 20);
  const allTimePr = parseFloat(currentPlanEx.pr_weight) || 0;
  const prE1rm = parseFloat(currentPlanEx.pr_e1rm) || 0;

  // Filter working sets
  // Smart warmup detection:
  // 1) Explicit 'warmup' set type
  // 2) If user forgot to select 'warmup' and logged set 1 with weight <= 60% of baseRecWeight (e.g. 20 kg bar when working weight is 60 kg)
  const workingSets = currentSets.filter((s, idx) => {
    if ((s.set_type || 'normal') === 'warmup') return false;
    if (idx === 0 && baseRecWeight >= 30 && parseFloat(s.weight) <= baseRecWeight * 0.6) {
      return false; // Auto-classify accidental normal as warmup!
    }
    return true;
  });
  const completedCount = workingSets.length;
  const nextSetNum = completedCount + 1;
  const isFinalSet = nextSetNum === targetSets;

  // Step increment: smaller for dumbbells / small muscle isolation, standard for barbells
  const nameLow = exName.toLowerCase();
  const isDumbbellOrSmall = nameLow.includes('гантел') || 
                            nameLow.includes('махи') || 
                            nameLow.includes('бицепс') || 
                            nameLow.includes('трицепс') || 
                            nameLow.includes('пресс');
  const isBarbellOrLegs = nameLow.includes('присед') || 
                          nameLow.includes('ногами') || 
                          nameLow.includes('гакк') || 
                          nameLow.includes('станов') || 
                          nameLow.includes('румынск');

  const weightStep = isDumbbellOrSmall ? 1.0 : (isBarbellOrLegs ? 2.5 : 2.5);

  // If no working sets done yet (about to do Set 1)
  if (workingSets.length === 0) {
    const startE1rm = baseRecWeight > 0 ? Math.round(baseRecWeight * (1.0 + maxReps / 30.0) * 10) / 10 : 0;
    let startMsg = '';
    if (currentSets.length > 0) {
      const lastWarmup = currentSets[currentSets.length - 1];
      startMsg = `Разминка зафиксирована (${lastWarmup.weight} кг × ${lastWarmup.reps} повт.). Переходим к рабочему подходу 1: расчетный вес ${baseRecWeight} кг на ${targetRepsStr} повт.`;
    } else {
      startMsg = isBodyweight && baseRecWeight === 0
        ? `Подход 1 из ${targetSets}: свой вес (0 кг) на ${targetRepsStr} повт.`
        : `Подход 1 из ${targetSets}: расчетный рабочий вес ${baseRecWeight} кг на ${targetRepsStr} повт. (расчетный 1ПМ: ~${startE1rm} кг).`;
      if (currentPlanEx.recommendation_note) {
        startMsg = `${currentPlanEx.recommendation_note} ${startMsg}`;
      }
    }
    if (allTimePr > 0) {
      startMsg += ` 🏆 Ваш рекорд: ${allTimePr} кг.`;
    }

    return {
      status: 'START',
      badge: currentSets.length > 0 ? 'РАЗМИНКА ПРОЙДЕНА ✅' : (isBodyweight && baseRecWeight === 0 ? 'СВОЙ ВЕС 🎯' : 'СТАРТОВЫЙ ВЕС 🎯'),
      badgeColor: currentSets.length > 0 ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30 font-black' : 'bg-[#fc4c02]/15 text-[#fc4c02] border-[#fc4c02]/30',
      recWeight: baseRecWeight,
      recReps: maxReps,
      recRest: isBarbellOrLegs ? 120 : isDumbbellOrSmall ? 60 : 90,
      e1rm: startE1rm,
      message: startMsg,
      canApply: false
    };
  }

  // Get the last working set
  const lastSet = workingSets[workingSets.length - 1];
  const lastWeight = (lastSet.weight !== undefined && lastSet.weight !== null && !isNaN(parseFloat(lastSet.weight)))
    ? parseFloat(lastSet.weight)
    : baseRecWeight;
  const lastReps = parseInt(lastSet.reps, 10) || minReps;
  const lastType = lastSet.set_type || 'normal';

  // Calculate current set e1RM (Epley formula)
  const currentSetE1rm = Math.round(lastWeight * (1.0 + lastReps / 30.0) * 10) / 10;

  let recWeight = lastWeight;
  let recReps = maxReps;
  let recRest = isBarbellOrLegs ? 120 : isDumbbellOrSmall ? 60 : 90;
  let badge = 'ДЕРЖАТЬ ВЕС 💪';
  let badgeColor = 'bg-sky-500/20 text-sky-400 border-sky-500/30';
  let message = '';
  let status = 'MAINTAIN';

  // Special handling for pure bodyweight sets (weight === 0)
  if (isBodyweight && lastWeight === 0) {
    if (lastReps >= maxReps) {
      recWeight = 0;
      recReps = maxReps;
      status = 'TOP_HIT';
      badge = 'СВОЙ ВЕС ЗАКРЫТ 🎯';
      badgeColor = 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30 font-black';
      message = `Отличный сет! Выполнено ${lastReps} повт. со своим весом. Сохраняйте 0 кг (свой вес) для закрепления или при желании накиньте +1.25–2.5 кг.`;
    } else if (lastReps < minReps) {
      recWeight = 0;
      recReps = minReps;
      status = 'DECREASE';
      badge = 'СВОЙ ВЕС ⚖️';
      badgeColor = 'bg-amber-500/20 text-amber-400 border-amber-500/30 font-black';
      message = `Утомление: ${lastReps} повт. Работаем со своим весом (0 кг). Отдохните подольше (+30 сек).`;
    } else {
      recWeight = 0;
      recReps = lastReps;
      status = 'IN_ZONE';
      badge = 'СВОЙ ВЕС 💪';
      badgeColor = 'bg-sky-500/20 text-sky-400 border-sky-500/30';
      message = `Хороший рабочий сет со своим весом (${lastReps} повт.). Держим 0 кг на подход ${nextSetNum}.`;
    }
  }
  // 1. OVERSHOT REPS (e.g. Target 8-10, did 11 or 12+)
  else if (lastReps > maxReps) {
    const repsOver = lastReps - maxReps;
    const addStep = repsOver >= 3 ? weightStep * 2 : weightStep;
    recWeight = Math.round((lastWeight + addStep) * 10) / 10;
    recReps = maxReps;
    status = 'INCREASE';
    recRest += 15;
    badge = `ПОВЫСИТЬ ВЕС (+${addStep} кг) 🚀`;
    badgeColor = 'bg-[#fc4c02]/20 text-[#fc4c02] border-[#fc4c02]/40 ring-1 ring-[#fc4c02]/40 font-black';
    message = `Высокий запас сил (RIR ~3)! Выжато ${lastReps} повт. с весом ${lastWeight} кг (расчетный 1ПМ: ${currentSetE1rm} кг). На подход ${nextSetNum} поставьте ${recWeight} кг для пикового стимула гипертрофии.`;
    if (allTimePr > 0 && recWeight > allTimePr) {
      message += ` 🔥 Вы идете на новый рекорд (текущий PR: ${allTimePr} кг)!`;
    }
  }
  // 2. SEVERE UNDERSHOT OR FAILURE (e.g. Target 8-10, failed at 5 or 6 reps)
  else if (lastReps < minReps || (lastType === 'failure' && lastReps <= minReps)) {
    const repsShort = minReps - lastReps;
    const dropStep = repsShort >= 3 ? weightStep * 2 : weightStep;
    recWeight = Math.max(isDumbbellOrSmall ? 2 : 10, Math.round((lastWeight - dropStep) * 10) / 10);
    recReps = minReps;
    status = 'DECREASE';
    recRest += 30; // Extra rest to replenish ATP/PCr
    badge = `СНИЗИТЬ ВЕС (-${dropStep} кг) ⚖️`;
    badgeColor = 'bg-amber-500/20 text-amber-400 border-amber-500/30 ring-1 ring-amber-400 font-black';
    message = `Раннее мышечное утомление: ${lastReps} повт. (ниже ${targetRepsStr}). Сбросьте до ${recWeight} кг на подход ${nextSetNum}, чтобы сохранить чистоту биомеханики и набрать качественный тренировочный объем. Отдохните подольше (+30 сек).`;
  }
  // 3. HIT TOP OF RANGE (e.g. Target 8-10, did 10 clean reps)
  else if (lastReps === maxReps) {
    status = 'TOP_HIT';
    badge = 'ТОЧНОЕ ПОПАДАНИЕ 🎯';
    badgeColor = 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30 font-black';
    if (isFinalSet) {
      recWeight = lastWeight;
      recReps = maxReps;
      message = `Идеальные ${lastReps} повт.! Заключительный ${nextSetNum}-й подход: выжмите максимум на ${recWeight} кг с контролем негативной фазы (2–3 сек).`;
    } else {
      recWeight = lastWeight;
      recReps = maxReps;
      message = `Точно в цель (${lastWeight} кг × ${lastReps}, 1ПМ ~${currentSetE1rm} кг). Оставьте ${lastWeight} кг на подход ${nextSetNum}. Если чувствуете мощный драйв — накиньте +${weightStep} кг.`;
    }
  }
  // 4. SOLID WORK ZONE (e.g. Target 8-10, did 8 or 9 reps)
  else {
    status = 'IN_ZONE';
    badge = 'РАБОЧИЙ ТЕМП 💪';
    badgeColor = 'bg-sky-500/20 text-sky-400 border-sky-500/30';
    recWeight = lastWeight;
    recReps = lastReps;
    message = `Отличный рабочий сет (${lastWeight} кг × ${lastReps} повт.). Оставляем ${recWeight} кг на подход ${nextSetNum}. Контролируйте пиковое сокращение в верхней точке.`;
  }

  if (isFinalSet) {
    message += ' 🔥 Финальный подход упражнения!';
  }

  return {
    status,
    badge,
    badgeColor,
    recWeight,
    recReps,
    recRest,
    e1rm: currentSetE1rm,
    message,
    canApply: recWeight !== lastWeight
  };
}


// ==========================================
// 🎨 STYLISH EXERCISE PICKER MODAL (FOR ANALYTICS & EXTRA)
// ==========================================
function ExercisePickerModal({ isOpen, onClose, exercises, selectedId, onSelect }) {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('Все');

  if (!isOpen) return null;

  const categories = ['Все', 'Грудь', 'Спина', 'Плечи', 'Руки', 'Ноги', 'Пресс'];

  const filtered = exercises.filter(ex => {
    const matchesSearch = ex.name.toLowerCase().includes(search.toLowerCase());
    const matchesCat = activeCategory === 'Все' || ex.category === activeCategory;
    return matchesSearch && matchesCat;
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-in fade-in duration-150">
      <div 
        className="w-full max-w-lg bg-gym-900 border border-gym-700/80 rounded-t-3xl sm:rounded-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-gym-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-white">Выберите упражнение</h3>
            <p className="text-[11px] text-slate-400">Нажмите на карточку для выбора</p>
          </div>
          <button 
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gym-800 flex items-center justify-center text-slate-400 hover:text-white"
          >
            <Icons.Close />
          </button>
        </div>

        <div className="p-3 border-b border-gym-800/80 bg-gym-950/50">
          <div className="relative">
            <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
              <Icons.Search />
            </div>
            <input 
              type="text"
              placeholder="Поиск упражнения..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-gym-950 border border-gym-700 rounded-2xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              autoFocus
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">✕</button>
            )}
          </div>

          <div className="flex space-x-1.5 overflow-x-auto no-scrollbar pt-2.5 pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`text-xs px-3 py-1 rounded-xl whitespace-nowrap font-bold transition ${
                  activeCategory === cat ? 'bg-emerald-500 text-gym-950 shadow-sm' : 'bg-gym-800 text-slate-400 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-y-auto p-3 space-y-2 flex-1">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">Ничего не найдено</div>
          ) : (
            filtered.map((ex) => {
              const isSelected = ex.id == selectedId;
              const catClass = categoryColors[ex.category] || categoryColors['Базовые'];
              return (
                <div
                  key={ex.id}
                  onClick={() => {
                    onSelect(ex.id);
                    onClose();
                  }}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between active:scale-98 ${
                    isSelected 
                      ? 'bg-emerald-500/15 border-emerald-500/60 shadow-md' 
                      : 'bg-gym-950/70 border-gym-800 hover:border-gym-700'
                  }`}
                >
                  <div className="space-y-1 pr-2">
                    <p className={`font-bold text-sm ${isSelected ? 'text-emerald-400' : 'text-slate-100'}`}>
                      {ex.name}
                    </p>
                    <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-md border ${catClass}`}>
                      {ex.category || 'Базовые'}
                    </span>
                  </div>
                  {isSelected && (
                    <span className="w-6 h-6 rounded-full bg-emerald-500 text-gym-950 flex items-center justify-center text-xs font-black">
                      ✓
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 🔄 SMART EXERCISE SWAP MODAL
// ==========================================
function SwapExerciseModal({ isOpen, onClose, currentEx, exercises, onSwap }) {
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const tg = window.Telegram?.WebApp;
    if (tg?.BackButton) {
      tg.BackButton.show();
      const handleBack = () => onClose();
      tg.BackButton.onClick(handleBack);
      return () => {
        tg.BackButton.offClick(handleBack);
        tg.BackButton.hide();
      };
    }
  }, [isOpen, onClose]);

  if (!isOpen || !currentEx) return null;

  const alternatives = currentEx.alternatives || [];

  return (
    <div 
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div 
        className="w-full max-w-lg bg-gym-900 border border-gym-700/80 rounded-t-3xl sm:rounded-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-gym-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-white">Замена упражнения</h3>
            <p className="text-[11px] text-slate-400">
              Заменяем: <span className="text-emerald-400 font-bold">{currentEx.name}</span>
            </p>
          </div>
          <button 
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gym-800 flex items-center justify-center text-slate-400 hover:text-white"
          >
            <Icons.Close />
          </button>
        </div>

        <div className="overflow-y-auto p-4 space-y-4 flex-1">
          {/* Direct Recommended Alternatives */}
          {alternatives.length > 0 && (
            <div className="space-y-2">
              <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                ⭐ Рекомендуемые аналоги (та же мышечная группа)
              </span>
              <div className="space-y-2">
                {alternatives.map((altName) => (
                  <div
                    key={altName}
                    onClick={() => {
                      onSwap(currentEx.name, altName);
                      onClose();
                    }}
                    className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 hover:border-emerald-400 cursor-pointer transition active:scale-98 flex items-center justify-between"
                  >
                    <div className="pr-2">
                      <p className="font-bold text-sm text-white">{altName}</p>
                      <p className="text-[10px] text-emerald-400 mt-0.5">Аналогичный вектор и биомеханика</p>
                    </div>
                    <span className="text-xs bg-emerald-500 text-gym-950 font-black px-3 py-1.5 rounded-xl whitespace-nowrap">
                      Выбрать
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Search any other exercise from gym list */}
          <div className="space-y-2 pt-2 border-t border-gym-800">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Все упражнения базы
            </span>
            <div className="relative">
              <input
                type="text"
                placeholder="Поиск по названию..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full bg-gym-950 border border-gym-700 rounded-2xl pl-4 pr-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {exercises
                .filter(e => e.name !== currentEx.name && e.name.toLowerCase().includes(search.toLowerCase()))
                .slice(0, 20)
                .map(e => (
                  <div
                    key={e.id}
                    onClick={() => {
                      onSwap(currentEx.name, e.name);
                      onClose();
                    }}
                    className="p-2.5 rounded-xl bg-gym-950/60 border border-gym-800 hover:border-gym-700 cursor-pointer flex items-center justify-between text-xs transition active:scale-98"
                  >
                    <span className="text-slate-200 font-medium">{e.name}</span>
                    <span className="text-[10px] text-slate-400">{e.category}</span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 🪜 WARMUP LADDER MODAL (SMART PYRAMID)
// ==========================================
function WarmupLadderModal({ isOpen, onClose, exerciseName, targetWeight, onSelectStep }) {
  useEffect(() => {
    if (!isOpen) return;
    const tg = window.Telegram?.WebApp;
    if (tg?.BackButton) {
      tg.BackButton.show();
      const handleBack = () => onClose();
      tg.BackButton.onClick(handleBack);
      return () => {
        tg.BackButton.offClick(handleBack);
        tg.BackButton.hide();
      };
    }
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  const ladder = calculateWarmupLadder(targetWeight, exerciseName);

  return (
    <div 
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div 
        className="w-full max-w-lg bg-gym-900 border border-gym-700/80 rounded-t-3xl sm:rounded-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-gym-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center space-x-1.5">
              <span>🪜 Разминочная лестница</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Для: <span className="text-emerald-400 font-bold">{exerciseName}</span> (цель {targetWeight} кг)
            </p>
          </div>
          <button 
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gym-800 flex items-center justify-center text-slate-400 hover:text-white"
          >
            ✕
          </button>
        </div>

        <div className="p-4 space-y-2.5 overflow-y-auto flex-1">
          <p className="text-xs text-slate-300 leading-relaxed bg-gym-950 p-3 rounded-2xl border border-gym-800">
            💡 Разминочные сеты подготавливают суставы и ЦНС, не утомляя мышцы перед рабочим весом. Нажмите на нужный шаг, чтобы применить его:
          </p>

          <div className="space-y-2">
            {ladder.map((step) => (
              <div
                key={step.step}
                onClick={() => {
                  onSelectStep(step.weight, step.reps, step.isTarget ? 'normal' : 'warmup');
                  onClose();
                }}
                className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between active:scale-98 ${
                  step.isTarget
                    ? 'bg-emerald-500/10 border-emerald-500/40 hover:border-emerald-400'
                    : 'bg-gym-950/80 border-gym-800 hover:border-gym-700'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <span className={`text-[10px] font-black px-1.5 py-0.5 rounded ${
                      step.isTarget ? 'bg-emerald-500 text-gym-950' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                    }`}>
                      {step.isTarget ? 'РАБОЧИЙ' : (String(step.step).startsWith('P') || String(step.step).startsWith('W') ? `${step.step} (${step.pct})` : `ШАГ ${step.step} (${step.pct})`)}
                    </span>
                    <span className="text-sm font-black text-white">{step.weight} кг × {step.reps} повт.</span>
                  </div>
                  <p className="text-[11px] text-slate-400">{step.label}</p>
                </div>

                <button className={`text-xs font-black px-3 py-1.5 rounded-xl transition ${
                  step.isTarget ? 'bg-emerald-500 text-gym-950 shadow-sm' : 'bg-gym-800 text-slate-200 hover:bg-gym-700'
                }`}>
                  Выбрать
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="p-3 border-t border-gym-800 bg-gym-950">
          <button
            onClick={onClose}
            className="w-full py-2.5 bg-gym-800 hover:bg-gym-700 text-slate-300 font-bold text-xs rounded-xl"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 🎬 EXERCISE VIDEO & TECHNIQUE MODAL
// ==========================================
function ExerciseVideoModal({ isOpen, onClose, exerciseName, guide, warmupPyramid }) {
  const [videoTab, setVideoTab] = useState('animation'); // 'animation' | 'youtube'

  useEffect(() => {
    if (!isOpen) return;
    const tg = window.Telegram?.WebApp;
    if (tg?.BackButton) {
      tg.BackButton.show();
      const handleBack = () => onClose();
      tg.BackButton.onClick(handleBack);
      return () => {
        tg.BackButton.offClick(handleBack);
        tg.BackButton.hide();
      };
    }
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  let currentGuide = guide;
  const isMachinePullover = exerciseName && (
    exerciseName.toLowerCase().includes('пуловер в тренажере') ||
    exerciseName.toLowerCase().includes('рычажный пуловер') ||
    (exerciseName.toLowerCase().includes('пуловер') && !exerciseName.toLowerCase().includes('гантел'))
  );

  if (isMachinePullover) {
    currentGuide = {
      name: "Пуловер в тренажере",
      slug: "machine_pullover",
      local_video: "/static/videos/machine_pullover.gif",
      remote_video: "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/2285-4U7iLb5.gif",
      youtube_id: "0NsItkiCbpA",
      primary_muscle: "Широчайшие мышцы спины (изоляция латеральных волокон и низа спины)",
      secondary_muscles: "Большая круглая мышца, задняя дельта, большая грудная, трицепс",
      setup: "1. Отрегулируйте высоту сиденья желтым рычагом внизу: ось вращения рычага тренажера (желтая отметка на поворотном шарнире) должна находиться строго на одном уровне с вашими плечевыми суставами.\n2. Сядьте плотно, прижмите таз и спину к вертикальной спинке.\n3. Нажмите ногой на вспомогательную желтую педаль (Foot Assist) у основания, чтобы приблизить рычаг вперед к себе без опасного заламывания плеч назад.\n4. Упритесь локтями в мягкие подушки рычага, положите ладони на рукояти легким хватом без сжатия (хват «крюками»).\n5. Плавно отпустите ножную педаль — нагрузка мягко перейдет на локти и широчайшие мышцы.",
      technique: "1. Инициация: Сделайте мощный выдох и начните давить локтями вниз по круговой траектории. Мысленно тяните локти прямо в боковые карманы.\n2. Давление: Всё движение выполняется исключительно давлением локтей в подушки — кисти и предплечья остаются расслабленными и не должны забирать нагрузку.\n3. Пиковое сокращение: В нижней точке прижмите локти максимально близко к корпусу/животу и сделайте отчетливую паузу на 1–2 секунды, максимально прожимая широчайшие мышцы.\n4. Негативная фаза: На глубоком вдохе плавно и подконтрольно за 2–3 секунды возвращайте рычаг вверх. Остановитесь в верхней точке приятного натяжения широчайших, не доводя плиты стека до соударения, чтобы сохранить непрерывное напряжение в спине.",
      mistakes: "• Попытка тянуть рукояти кистями и предплечьями (включаются руки вместо широчайших).\n• Отрыв поясницы или таза от спинки с наклоном всего корпуса вперед (читерство весом тела).\n• Слишком сильное заведение локтей назад за голову в верхней точке без контроля.\n• Резкий бросок веса в негативной фазе и стук блинов в стеке.\n• Пренебрежение ножной педалью при старте и завершении подхода.",
      joint_safety: "Рычажный тренажер полностью защищает локти и плечевые суставы от перегрузки, присущей пуловеру с гантелью на скамье. Чтобы не травмировать плечи, всегда нажимайте ножную педаль перед тем как взять или отпустить рукояти!",
      breathing: "Вдох — при медленном подъеме рычага вверх (раскрытие грудной клетки и натяжение широчайших). Мощный выдох — при опускании локтей вниз к поясу (пиковое сжатие)."
    };
  } else if (!currentGuide) {
    currentGuide = {
      name: exerciseName,
      primary_muscle: "Основная группа мышц",
      setup: "Примите устойчивое исходное положение, напрягите мышцы кора и сведите лопатки.",
      technique: "Выполняйте движение подконтрольно: 2 секунды на негативную фазу, мощный концентрический подъем, пауза в точке сокращения.",
      mistakes: "Избегайте читинга, раскачки корпусом и излишнего веса, ломающего траекторию.",
      breathing: "Вдох на опускании/растяжении, выдох на преодолении нагрузки.",
      joint_safety: "Контролируйте углы в суставах, не блокируйте локти и колени до щелчка."
    };
  }

  const activeWarmupPyramid = warmupPyramid || currentGuide?.warmup_pyramid || (
    exerciseName && (
      exerciseName.toLowerCase().includes('нейтральн') ||
      exerciseName.toLowerCase().includes('хаммер')
    ) ? [
      { code: "P1", weight: 5.0, reps: 20, stage: "🔥 Преактивация: разгибания на блоке с канатом", target: "Разогрев сухожилия трицепса, стимуляция притока синовиальной жидкости" },
      { code: "P2", weight: 3.0, reps: 15, stage: "🔥 Эксцентрика предплечья (гантель 2–4 кг, опускание 3 сек)", target: "Включение стабилизаторов кисти до того, как взят рабочий вес" },
      { code: "W1", weight: 8.0, reps: 10, stage: "Нейтральный жим (разминка): мост + мертвая хватка", target: "Контроль «моста», сведение лопаток и мертвая хватка" },
      { code: "W2", weight: 14.0, reps: 5, stage: "Подводящий к рабочему весу", target: "Подготовка ЦНС к рабочему сету" }
    ] : null
  );

  return (
    <div 
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div 
        className="w-full max-w-lg bg-gym-900 border border-gym-700/80 rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-gym-800 flex items-center justify-between bg-gym-950/60">
          <div>
            <div className="flex items-center space-x-2">
              <span className="w-2 h-2 rounded-full bg-sky-400"></span>
              <h3 className="text-base font-extrabold text-white leading-tight">
                Техника упражнения
              </h3>
            </div>
            <p className="text-[11px] text-sky-400 font-bold mt-0.5">
              {currentGuide.primary_muscle || "Силовое упражнение"}
            </p>
          </div>
          <button 
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gym-800 flex items-center justify-center text-slate-400 hover:text-white"
          >
            <Icons.Close />
          </button>
        </div>

        {/* Modal Scrollable Content */}
        <div className="overflow-y-auto p-4 space-y-4 flex-1">
          {/* Exercise Title */}
          <div>
            <h2 className="text-xl font-black text-white tracking-tight">
              {exerciseName}
            </h2>
            {currentGuide.secondary_muscles && (
              <p className="text-xs text-slate-400 mt-0.5">
                Синергисты: <span className="text-slate-300">{currentGuide.secondary_muscles}</span>
              </p>
            )}
          </div>

          {/* Media Player Tabs */}
          <div className="space-y-2">
            <div className="flex bg-gym-950 border border-gym-800 rounded-xl p-1 text-xs">
              <button
                onClick={() => setVideoTab('animation')}
                className={`flex-1 py-1.5 rounded-lg font-bold transition flex items-center justify-center space-x-1 ${
                  videoTab === 'animation'
                    ? 'bg-sky-500 text-gym-950 shadow font-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>🔄 3D Анимация (Офлайн)</span>
              </button>
              {currentGuide.youtube_id && (
                <button
                  onClick={() => setVideoTab('youtube')}
                  className={`flex-1 py-1.5 rounded-lg font-bold transition flex items-center justify-center space-x-1 ${
                    videoTab === 'youtube'
                      ? 'bg-sky-500 text-gym-950 shadow font-black'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span>📺 Видео YouTube</span>
                </button>
              )}
            </div>

            {/* Video Viewport */}
            <div className="w-full bg-gym-950 border border-gym-800 rounded-2xl overflow-hidden shadow-inner flex flex-col items-center justify-center min-h-[220px]">
              {videoTab === 'animation' ? (
                <div className="relative w-full flex flex-col items-center justify-center py-2 bg-gradient-to-b from-gym-950 via-gym-900/50 to-gym-950">
                  {currentGuide.local_video || currentGuide.remote_video ? (
                    <img 
                      src={(() => {
                        const v = currentGuide.local_video || currentGuide.remote_video;
                        return v && v.startsWith('/static/videos/') && !v.includes('?v=') ? `${v}?v=76` : v;
                      })()} 
                      alt={exerciseName}
                      className="max-h-64 object-contain rounded-xl"
                    />
                  ) : (
                    <div className="py-12 text-slate-400 text-xs">Анимация загружается...</div>
                  )}
                  <span className="text-[10px] text-slate-400 mt-1 uppercase font-mono tracking-wider">
                    ⚡ Зацикленная биомеханика движения
                  </span>
                </div>
              ) : (
                <div className="w-full aspect-video bg-black">
                  {currentGuide.youtube_id && (
                    <iframe
                      className="w-full h-full"
                      src={`https://www.youtube-nocookie.com/embed/${currentGuide.youtube_id}?autoplay=1&mute=1&playsinline=1`}
                      title={exerciseName}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    ></iframe>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ⚡ WARMUP PRE-ACTIVATION PROTOCOL (FOR JOINT REHAB / ELBOW SAFETY) */}
          {activeWarmupPyramid && activeWarmupPyramid.length > 0 && (
            <div className="bg-[#141722] border border-amber-500/40 rounded-2xl p-3.5 space-y-2.5 shadow-lg shadow-amber-500/10">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <div className="flex items-center space-x-1.5">
                  <span className="text-amber-400 text-sm">⚡</span>
                  <span className="text-xs font-black uppercase text-amber-300 tracking-wide font-sans">
                    Точечный протокол преактивации локтей
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-mono font-bold">
                  Warm-up Protocol
                </span>
              </div>

              <p className="text-[11px] text-zinc-300 leading-relaxed">
                Автоматический протокол подготовки сухожилий перед рабочими весами:
              </p>

              <div className="space-y-1.5">
                {activeWarmupPyramid.map((step, sIdx) => (
                  <div key={sIdx} className="bg-[#18191d] border border-white/5 rounded-xl p-2.5 flex items-center justify-between">
                    <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                      <span className="w-8 h-8 rounded-lg flex items-center justify-center font-mono font-black text-xs bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
                        {step.code || `W${sIdx + 1}`}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white leading-snug">
                          {step.stage || step.label}
                        </div>
                        {step.target && (
                          <div className="text-[10px] text-zinc-400 mt-0.5 leading-tight">
                            Цель: {step.target}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono">
                      <span className="text-xs font-bold text-amber-300 bg-amber-500/10 px-2 py-1 rounded-md border border-amber-500/20">
                        {step.weight} кг × {step.reps}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-200/90 flex items-center space-x-1.5 font-sans">
                <span>💡</span>
                <span>В окне активной тренировки эти разминочные шаги отмечаются автоматически в 1 тап прямо перед основным жимом.</span>
              </div>
            </div>
          )}

          {/* Structured Step-by-Step Technique Instructions */}
          <div className="space-y-2.5 pt-1">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-400">
              Пошаговая инструкция тренера
            </h4>

            {currentGuide.setup && (
              <div className="bg-gym-950 border border-gym-800/80 rounded-2xl p-3.5 space-y-1">
                <span className="text-[11px] font-extrabold text-sky-400 uppercase tracking-wider flex items-center space-x-1">
                  <span>🎯 1. Исходное положение</span>
                </span>
                <p className="text-xs text-slate-200 leading-relaxed">
                  {currentGuide.setup}
                </p>
              </div>
            )}

            {currentGuide.technique && (
              <div className="bg-gym-950 border border-gym-800/80 rounded-2xl p-3.5 space-y-1">
                <span className="text-[11px] font-extrabold text-emerald-400 uppercase tracking-wider flex items-center space-x-1">
                  <span>⚙️ 2. Механика и траектория движения</span>
                </span>
                <p className="text-xs text-slate-200 leading-relaxed">
                  {currentGuide.technique}
                </p>
              </div>
            )}

            {currentGuide.joint_safety && (
              <div className="bg-gym-950 border border-emerald-500/30 rounded-2xl p-3.5 space-y-1">
                <span className="text-[11px] font-extrabold text-emerald-400 uppercase tracking-wider flex items-center space-x-1">
                  <span>🛡️ 3. Защита суставов (Gemini Coach)</span>
                </span>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {currentGuide.joint_safety}
                </p>
              </div>
            )}

            {currentGuide.mistakes && (
              <div className="bg-gym-950 border border-rose-500/20 rounded-2xl p-3.5 space-y-1">
                <span className="text-[11px] font-extrabold text-rose-400 uppercase tracking-wider flex items-center space-x-1">
                  <span>⚠️ 4. Чего категорически избегать</span>
                </span>
                <p className="text-xs text-rose-200/90 leading-relaxed">
                  {currentGuide.mistakes}
                </p>
              </div>
            )}

            {currentGuide.breathing && (
              <div className="bg-gym-950 border border-gym-800/80 rounded-2xl p-3.5 space-y-1">
                <span className="text-[11px] font-extrabold text-amber-400 uppercase tracking-wider flex items-center space-x-1">
                  <span>🫁 5. Дыхание</span>
                </span>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {currentGuide.breathing}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer Button */}
        <div className="p-3.5 border-t border-gym-800 bg-gym-950/80">
          <button
            onClick={onClose}
            className="w-full py-3.5 bg-sky-500 hover:bg-sky-400 text-gym-950 font-black text-sm uppercase tracking-wider rounded-2xl shadow-lg shadow-sky-500/20 active:scale-98 transition flex items-center justify-center space-x-2"
          >
            <span>✓ ВСЕ ПОНЯТНО, К ПОДХОДУ</span>
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 🚀 PERSONALIZED ONBOARDING SCREEN
// ==========================================
function OnboardingScreen({ initialProfile, onComplete, onCancel }) {
  const tgUser = getTelegramUser();
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  const [formData, setFormData] = useState({
    name: initialProfile?.name && initialProfile.name !== 'Атлет' ? initialProfile.name : (tgUser.name !== 'Атлет' ? tgUser.name : ''),
    gender: initialProfile?.gender || 'male',
    age: initialProfile?.age ? String(initialProfile.age) : '26',
    height: initialProfile?.height ? String(initialProfile.height) : '178',
    weight: initialProfile?.weight ? String(initialProfile.weight) : '75',
    experience_level: initialProfile?.experience_level || 'beginner',
    fitness_goal: initialProfile?.fitness_goal || 'hypertrophy',
    injuries: initialProfile?.injuries || '',
    equipment: 'gym',
    onboarding_completed: 1
  });

  const heightM = (parseFloat(formData.height) || 178) / 100;
  const weightKg = parseFloat(formData.weight) || 75;
  const bmi = heightM > 0 ? (weightKg / (heightM * heightM)).toFixed(1) : 23.5;

  const commonInjuries = [
    { id: 'none', label: '🛡️ Нет, всё в порядке' },
    { id: 'плеч', label: '⚠️ Беречь плечи', tip: 'нейтральный хват, угол локтей 45°' },
    { id: 'поясниц', label: '⚠️ Беречь поясницу', tip: 'стабилизация кора, без осевого перегруза' },
    { id: 'колен', label: '⚠️ Беречь колени', tip: 'контроль траектории, без замка суставов' },
    { id: 'кист', label: '⚠️ Беречь кисти/локти', tip: 'мягкий хват, фиксация запястий' }
  ];

  const toggleInjury = (id) => {
    triggerHaptic('light');
    if (id === 'none') {
      setFormData(prev => ({ ...prev, injuries: '' }));
      return;
    }
    const currentList = (formData.injuries || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    let updated;
    if (currentList.some(item => item.includes(id))) {
      updated = currentList.filter(item => !item.includes(id));
    } else {
      updated = [...currentList, id];
    }
    setFormData(prev => ({ ...prev, injuries: updated.join(', ') }));
  };

  const handleFinish = async () => {
    setSubmitting(true);
    triggerHaptic('medium');
    const payload = {
      name: formData.name.trim() || tgUser.name || 'Атлет',
      gender: formData.gender,
      age: parseInt(formData.age) || 26,
      height: parseFloat(formData.height) || 178,
      weight: parseFloat(formData.weight) || 75,
      experience_level: formData.experience_level,
      fitness_goal: formData.fitness_goal,
      injuries: formData.injuries,
      equipment: 'gym',
      onboarding_completed: 1
    };

    // Save to localStorage immediately so user NEVER has to repeat onboarding even if offline / sleeping
    try {
      localStorage.setItem('gym_tracker_user_profile_' + tgUser.id, JSON.stringify(payload));
      localStorage.setItem('gym_tracker_onboarded_' + tgUser.id, '1');
    } catch (e) {}

    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const updated = await res.json();
        triggerHaptic('success');
        try {
          localStorage.setItem('gym_tracker_user_profile_' + tgUser.id, JSON.stringify(updated));
          localStorage.setItem('gym_tracker_onboarded_' + tgUser.id, '1');
        } catch (e) {}
        if (onComplete) onComplete(updated);
      } else {
        // Even if server returned error or cold start delay, local profile is saved
        if (onComplete) onComplete(payload);
      }
    } catch (e) {
      console.warn("Server profile save error, proceeding with local profile:", e);
      if (onComplete) onComplete(payload);
    } finally {
      setSubmitting(false);
    }
  };

  const estBench = Math.round(weightKg * 0.5 * (formData.gender === 'female' ? 0.6 : 1.0));
  const estSquat = Math.round(weightKg * 0.6 * (formData.gender === 'female' ? 0.6 : 1.0));
  const estPull = Math.round(weightKg * 0.45 * (formData.gender === 'female' ? 0.6 : 1.0));
  const recReps = formData.fitness_goal === 'strength' ? '5–7 повт.' : formData.fitness_goal === 'fat_loss' ? '10–15 повт.' : '8–12 повт.';

  return (
    <div className="min-h-screen bg-[var(--neu-base)] text-[var(--neu-text-primary)] flex flex-col justify-between max-w-lg mx-auto p-4 sm:p-6 font-sans safe-top safe-bottom">
      {/* Top Header & Step Indicator */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <img 
              src="/static/app-icon.png" 
              alt="GymTracker" 
              className="w-9 h-9 rounded-2xl neu-flat object-cover shrink-0" 
            />
            <div>
              <span className="text-xs font-black text-[var(--neu-text-primary)] uppercase tracking-wider block">GymTracker</span>
              <span className="text-[10px] text-emerald-500 font-bold">Персональная настройка</span>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <span className="text-xs font-mono font-bold text-[var(--neu-text-secondary)] neu-inset px-2.5 py-1 rounded-full">
              Шаг {step} из 4
            </span>
            {initialProfile && initialProfile.onboarding_completed === 1 && onCancel && (
              <button 
                type="button" 
                onClick={onCancel} 
                className="w-7 h-7 rounded-full neu-btn text-[var(--neu-text-muted)] hover:text-[var(--neu-text-primary)] flex items-center justify-center text-xs transition active:scale-95"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full neu-inset h-2 rounded-full overflow-hidden p-0.5">
          <div 
            className="bg-gradient-to-r from-emerald-500 via-sky-500 to-emerald-400 h-full transition-all duration-300 rounded-full"
            style={{ width: `${(step / 4) * 100}%` }}
          />
        </div>
      </div>

      {/* STEP 1: Body Parameters */}
      {step === 1 && (
        <div className="py-4 space-y-4 animate-in fade-in slide-in-from-right-4 duration-200">
          <div className="space-y-1">
            <h2 className="text-xl font-black text-[var(--neu-text-primary)] tracking-tight">
              Привет! 👋 Давай познакомимся
            </h2>
            <p className="text-xs text-[var(--neu-text-muted)]">
              Укажи свои параметры, чтобы алгоритм точно подобрал стартовые веса и темп прогрессии.
            </p>
          </div>

          <div className="space-y-3">
            {/* Name Input */}
            <div className="neu-flat rounded-2xl p-3.5 space-y-1">
              <label className="text-[10px] font-bold text-[var(--neu-text-muted)] uppercase tracking-wide block">Твое имя / позывной</label>
              <input
                type="text"
                placeholder="Например: Дмитрий"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full bg-transparent text-base font-bold text-[var(--neu-text-primary)] focus:outline-none placeholder-slate-400"
              />
            </div>

            {/* Gender Selection */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wide block">Пол</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'male', label: '👨 Мужской', sub: 'Базовый силовой расчет' },
                  { id: 'female', label: '👩 Женский', sub: 'Адаптивный женский расчет' }
                ].map(g => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => { triggerHaptic('light'); setFormData({ ...formData, gender: g.id }); }}
                    className={`p-3 rounded-2xl border flex flex-col items-center justify-center text-center transition active:scale-95 ${
                      formData.gender === g.id
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400 shadow-md ring-1 ring-emerald-400'
                        : 'bg-gym-900 text-slate-400 border-gym-800 hover:text-white'
                    }`}
                  >
                    <span className="text-sm font-black">{g.label}</span>
                    <span className="text-[9px] text-slate-400 mt-0.5">{g.sub}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Height, Weight, Age Grid */}
            <div className="grid grid-cols-3 gap-2">
              {/* Weight */}
              <div className="bg-gym-900 border border-gym-800 rounded-2xl p-3 flex flex-col justify-between">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Вес</span>
                <div className="flex items-baseline space-x-1 my-1">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={formData.weight}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => e.target.select()}
                    onChange={(e) => setFormData({ ...formData, weight: cleanNumericInput(e.target.value, true) })}
                    className="w-20 bg-transparent text-2xl font-black text-white focus:outline-none font-mono"
                  />
                  <span className="text-xs text-slate-400 font-bold">кг</span>
                </div>
                <span className="text-[9px] text-emerald-400 font-mono">База для %</span>
              </div>

              {/* Height */}
              <div className="bg-gym-900 border border-gym-800 rounded-2xl p-3 flex flex-col justify-between">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Рост</span>
                <div className="flex items-baseline space-x-1 my-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formData.height}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => e.target.select()}
                    onChange={(e) => setFormData({ ...formData, height: cleanNumericInput(e.target.value, false) })}
                    className="w-20 bg-transparent text-2xl font-black text-white focus:outline-none font-mono"
                  />
                  <span className="text-xs text-slate-400 font-bold">см</span>
                </div>
                <span className="text-[9px] text-slate-400 font-mono">ИМТ: {bmi}</span>
              </div>

              {/* Age */}
              <div className="bg-gym-900 border border-gym-800 rounded-2xl p-3 flex flex-col justify-between">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Возраст</span>
                <div className="flex items-baseline space-x-1 my-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formData.age}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => e.target.select()}
                    onChange={(e) => setFormData({ ...formData, age: cleanNumericInput(e.target.value, false) })}
                    className="w-16 bg-transparent text-2xl font-black text-white focus:outline-none font-mono"
                  />
                  <span className="text-xs text-slate-400 font-bold">лет</span>
                </div>
                <span className="text-[9px] text-slate-500 font-mono">ЦНС</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: Goal and Experience Level */}
      {step === 2 && (
        <div className="py-4 space-y-4 animate-in fade-in slide-in-from-right-4 duration-200">
          <div className="space-y-1">
            <h2 className="text-xl font-black text-white tracking-tight">
              Твоя главная цель 🎯
            </h2>
            <p className="text-xs text-slate-400">
              Это определит структуру рабочих подходов и диапазон целевых повторений.
            </p>
          </div>

          <div className="space-y-3">
            {/* Goal Cards */}
            <div className="space-y-2">
              {[
                { id: 'hypertrophy', icon: '🥩', title: 'Набор мышечной массы (Гипертрофия)', desc: 'Классический бодибилдинг с акцентом на объемы мышц', reps: '8–12 повторений в подходе' },
                { id: 'strength', icon: '⚡', title: 'Развитие силы и мощности', desc: 'Увеличение рабочих весов в базовых движениях', reps: '5–7 тяжелых повторений' },
                { id: 'fat_loss', icon: '🔥', title: 'Сушка, тонус и рельеф', desc: 'Высокая плотность сессии и поддержка дефицита калорий', reps: '10–15 плотных повторений' }
              ].map(g => (
                <div
                  key={g.id}
                  onClick={() => { triggerHaptic('light'); setFormData({ ...formData, fitness_goal: g.id }); }}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition active:scale-[0.99] flex items-start space-x-3 ${
                    formData.fitness_goal === g.id
                      ? 'bg-emerald-500/15 border-emerald-400 text-white shadow-lg ring-1 ring-emerald-400'
                      : 'bg-gym-900 border-gym-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="text-2xl mt-0.5">{g.icon}</span>
                  <div className="flex-1 space-y-0.5">
                    <h4 className="text-sm font-black text-white">{g.title}</h4>
                    <p className="text-[11px] text-slate-400 leading-snug">{g.desc}</p>
                    <span className="inline-block text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md mt-1 font-bold">
                      Целевые: {g.reps}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Experience Level */}
            <div className="space-y-1.5 pt-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wide block">Опыт тренировок в зале</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'beginner', title: 'Новичок', sub: 'До 1 года', step: 'Плавный старт' },
                  { id: 'intermediate', title: 'Средний', sub: '1–3 года', step: 'Базовый PPL' },
                  { id: 'advanced', title: 'Опытный', sub: '3+ года', step: 'Высокий темп' }
                ].map(l => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => { triggerHaptic('light'); setFormData({ ...formData, experience_level: l.id }); }}
                    className={`p-2.5 rounded-2xl border text-center transition active:scale-95 flex flex-col justify-between ${
                      formData.experience_level === l.id
                        ? 'bg-sky-500/20 text-sky-300 border-sky-400 font-black shadow-md ring-1 ring-sky-400'
                        : 'bg-gym-900 text-slate-400 border-gym-800 hover:text-white'
                    }`}
                  >
                    <span className="text-xs font-black">{l.title}</span>
                    <span className="text-[9px] text-slate-400 mt-0.5">{l.sub}</span>
                    <span className="text-[8px] text-sky-400 font-mono mt-1 font-bold">{l.step}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: Joint Safety & Injuries */}
      {step === 3 && (
        <div className="py-4 space-y-4 animate-in fade-in slide-in-from-right-4 duration-200">
          <div className="space-y-1">
            <h2 className="text-xl font-black text-white tracking-tight">
              Защита суставов 🛡️
            </h2>
            <p className="text-xs text-slate-400">
              Отметь суставы, требующие внимания. Gemini Coach автоматически настроит подсказки безопасной техники и исключит опасные углы.
            </p>
          </div>

          <div className="space-y-2.5">
            {commonInjuries.map(inj => {
              const isNone = inj.id === 'none';
              const active = isNone 
                ? !formData.injuries 
                : (formData.injuries || '').toLowerCase().includes(inj.id);

              return (
                <div
                  key={inj.id}
                  onClick={() => toggleInjury(inj.id)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition active:scale-[0.99] flex items-center justify-between ${
                    active
                      ? isNone 
                        ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300 font-bold'
                        : 'bg-rose-500/15 border-rose-400 text-rose-200 font-bold shadow-sm'
                      : 'bg-gym-900 border-gym-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <div className="space-y-0.5 pr-2">
                    <span className="text-sm font-black text-white block">{inj.label}</span>
                    {inj.tip && <span className="text-[10px] text-slate-400 block">{inj.tip}</span>}
                  </div>
                  <div className={`w-6 h-6 rounded-full border flex items-center justify-center text-xs font-black ${
                    active
                      ? isNone ? 'bg-emerald-500 text-gym-950 border-emerald-400' : 'bg-rose-500 text-white border-rose-400'
                      : 'border-gym-700 bg-gym-950 text-transparent'
                  }`}>
                    ✓
                  </div>
                </div>
              );
            })}

            <div className="pt-2">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wide block mb-1">
                Другие индивидуальные пожелания / травмы:
              </label>
              <input
                type="text"
                placeholder="Например: болит шея при подтягиваниях, грыжа поясницы"
                value={formData.injuries}
                onChange={(e) => setFormData({ ...formData, injuries: e.target.value })}
                className="w-full bg-gym-900 border border-gym-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-rose-500 transition"
              />
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: Calibration Summary & Launch */}
      {step === 4 && (
        <div className="py-4 space-y-4 animate-in fade-in slide-in-from-right-4 duration-200">
          <div className="space-y-1">
            <div className="flex items-center space-x-2 text-emerald-400 font-bold text-xs uppercase tracking-wider">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
              <span>ИИ-калибровка завершена</span>
            </div>
            <h2 className="text-xl font-black text-white tracking-tight">
              Твоя программа готова, {formData.name || 'Атлет'}! 🚀
            </h2>
            <p className="text-xs text-slate-400">
              Алгоритм адаптировал 3-дневный сплит Push / Pull / Legs под твой вес тела ({weightKg} кг) и цель.
            </p>
          </div>

          {/* Calibrated Program Card */}
          <div className="bg-gradient-to-br from-gym-900 to-gym-950 border border-gym-700/80 rounded-3xl p-4 space-y-3.5 shadow-2xl">
            <div className="flex items-center justify-between pb-2.5 border-b border-gym-800">
              <div className="flex items-center space-x-2">
                <span className="text-2xl">⚡</span>
                <div>
                  <h3 className="text-sm font-black text-white">Персональный PPL Сплит</h3>
                  <p className="text-[10px] text-slate-400">Варианты А & Б для гипертрофии</p>
                </div>
              </div>
              <span className="text-xs font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
                {recReps}
              </span>
            </div>

            {/* Estimated Initial Weights */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                🎯 Стартовые рабочие веса (расчет от веса тела):
              </span>
              <div className="grid grid-cols-3 gap-2 text-center font-mono">
                <div className="bg-gym-950/80 border border-gym-800/80 p-2.5 rounded-xl">
                  <span className="text-[9px] text-slate-400 block uppercase">Жим лежа</span>
                  <span className="text-base font-black text-sky-400">~{estBench} кг</span>
                </div>
                <div className="bg-gym-950/80 border border-gym-800/80 p-2.5 rounded-xl">
                  <span className="text-[9px] text-slate-400 block uppercase">Приседания</span>
                  <span className="text-base font-black text-emerald-400">~{estSquat} кг</span>
                </div>
                <div className="bg-gym-950/80 border border-gym-800/80 p-2.5 rounded-xl">
                  <span className="text-[9px] text-slate-400 block uppercase">Тяга блока</span>
                  <span className="text-base font-black text-amber-400">~{estPull} кг</span>
                </div>
              </div>
            </div>

            {/* Safety notes badge */}
            <div className="bg-gym-950/60 border border-gym-800/60 rounded-xl p-2.5 text-xs text-slate-300 flex items-start space-x-2">
              <span className="text-base mt-0.5">🛡️</span>
              <div className="text-[11px] leading-relaxed">
                <strong>Безопасность суставов:</strong> {formData.injuries ? `включен защитный режим (${formData.injuries})` : 'полная рабочая амплитуда с контролем техники'}.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Buttons (Back & Next) */}
      <div className="pt-4 border-t border-gym-800/80 flex items-center space-x-2">
        {step > 1 && (
          <button
            type="button"
            onClick={() => { triggerHaptic('light'); setStep(s => s - 1); }}
            className="py-3.5 px-4 bg-gym-900 hover:bg-gym-850 text-slate-300 font-bold text-xs rounded-2xl border border-gym-800 transition active:scale-95"
          >
            ‹ Назад
          </button>
        )}

        {step < 4 ? (
          <button
            type="button"
            onClick={() => { triggerHaptic('medium'); setStep(s => s + 1); }}
            className="flex-1 py-3.5 bg-gradient-to-r from-emerald-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-gym-950 font-black text-sm rounded-2xl shadow-lg shadow-emerald-500/20 active:scale-95 transition flex items-center justify-center space-x-2"
          >
            <span>ПРОДОЛЖИТЬ</span>
            <Icons.Next />
          </button>
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={handleFinish}
            className="flex-1 py-4 bg-gradient-to-r from-emerald-400 via-emerald-500 to-emerald-400 hover:from-emerald-300 text-gym-950 font-black text-sm uppercase tracking-wider rounded-2xl shadow-xl shadow-emerald-500/30 active:scale-95 transition flex items-center justify-center space-x-2"
          >
            {submitting ? (
              <div className="w-5 h-5 border-2 border-gym-950 border-t-transparent rounded-full animate-spin" />
            ) : (
              <>
                <span>🚀 ПЕРЕЙТИ К ТРЕНИРОВКАМ</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

// ==========================================
// 📱 MAIN APPLICATION COMPONENT
// ==========================================
function App() {
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const hash = window.location.hash.replace('#', '').toLowerCase();
      if (['workout', 'analytics', 'history', 'exercises', 'profile'].includes(hash)) {
        return hash;
      }
    } catch (e) {}
    return 'workout';
  });
  const [exercises, setExercises] = useState([]);
  const [activeWorkout, setActiveWorkout] = useState(null);

  const [theme, setTheme] = useState(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('theme');
      if (q === 'light' || q === 'dark') return q;
      return localStorage.getItem('gym_tracker_theme') || 'dark';
    } catch (e) {
      return 'dark';
    }
  });

  useEffect(() => {
    try {
      const isDark = theme === 'dark';
      if (isDark) {
        document.documentElement.classList.add('theme-neu-dark', 'dark');
        document.documentElement.classList.remove('theme-neu-light', 'theme-soft-neu');
        document.body.classList.add('theme-neu-dark');
        document.body.classList.remove('theme-neu-light', 'theme-soft-neu');
        document.documentElement.style.backgroundColor = '#0f1013';
        document.documentElement.style.colorScheme = 'dark';
      } else {
        document.documentElement.classList.add('theme-neu-light', 'theme-soft-neu');
        document.documentElement.classList.remove('theme-neu-dark', 'dark');
        document.body.classList.add('theme-neu-light', 'theme-soft-neu');
        document.body.classList.remove('theme-neu-dark', 'dark');
        document.documentElement.style.backgroundColor = '#f8f8fa';
        document.documentElement.style.colorScheme = 'light';
      }

      // Sync Safari & Chrome meta theme-color with active theme
      const metaTheme = document.querySelectorAll('meta[name="theme-color"]');
      metaTheme.forEach(m => m.setAttribute('content', isDark ? '#0f1013' : '#f8f8fa'));

      localStorage.setItem('gym_tracker_theme', theme);
    } catch (e) {}
  }, [theme]);

  const toggleTheme = () => {
    triggerHaptic('medium');
    setTheme(prev => prev === 'dark' ? 'light' : 'dark');
  };

  const currentUserId = getTelegramUser().id;

  const getCachedProfile = () => {
    try {
      const s = localStorage.getItem('gym_tracker_user_profile_' + currentUserId);
      if (s) {
        const p = JSON.parse(s);
        if (p && p.name) return p;
      }
    } catch (e) {}
    return null;
  };

  const getCachedHistory = () => {
    try {
      const s = localStorage.getItem('gym_tracker_history_' + currentUserId) ||
                localStorage.getItem('gym_tracker_full_workouts_' + currentUserId) ||
                localStorage.getItem('gym_tracker_full_workouts_backup');
      if (s) {
        const list = JSON.parse(s) || [];
        return list.map((w, idx) => ({
          ...w,
          id: w.id || (w.start_time ? ('w_' + w.start_time.replace(/\D/g, '')) : `w_${idx}`)
        }));
      }
    } catch (e) {}
    return [];
  };

  const initialCachedProfile = getCachedProfile();
  const [userProfile, setUserProfile] = useState(initialCachedProfile);
  const [historyWorkouts, setHistoryWorkouts] = useState(getCachedHistory);
  const [coachDays, setCoachDays] = useState([]);
  const [coachPrograms, setCoachPrograms] = useState(ONLYFITS_PROGRAMS_META);
  const [showNutritionModal, setShowNutritionModal] = useState(false);
  const [nutritionModalTab, setNutritionModalTab] = useState('manual');
  const [exerciseGuides, setExerciseGuides] = useState({});
  const [loading, setLoading] = useState(!initialCachedProfile);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showGamificationModal, setShowGamificationModal] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);

  const isInWorkoutFocus = !!activeWorkout && !isMinimized && activeTab === 'workout';

  const MAIN_TABS = useMemo(() => ['workout', 'analytics', 'history', 'exercises', 'profile'], []);
  const [slideDirection, setSlideDirection] = useState('forward'); // 'forward' | 'backward'
  const [touchOffset, setTouchOffset] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const touchStateRef = useRef(null);

  const switchTab = useCallback((newTab) => {
    if (!['workout', 'analytics', 'history', 'exercises', 'profile'].includes(newTab)) return;
    if (newTab === activeTab) return;
    const tabs = ['workout', 'analytics', 'history', 'exercises', 'profile'];
    const oldIdx = tabs.indexOf(activeTab);
    const newIdx = tabs.indexOf(newTab);
    if (oldIdx !== -1 && newIdx !== -1) {
      setSlideDirection(newIdx > oldIdx ? 'forward' : 'backward');
    }
    setActiveTab(newTab);
    try {
      window.location.hash = newTab;
    } catch (e) {}
  }, [activeTab]);

  useEffect(() => {
    const handleHash = () => {
      try {
        const hash = window.location.hash.replace('#', '').toLowerCase();
        if (['workout', 'analytics', 'history', 'exercises', 'profile'].includes(hash) && hash !== activeTab) {
          switchTab(hash);
        }
      } catch (e) {}
    };
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [activeTab, switchTab]);

  const handleTouchStart = useCallback((e) => {
    if (isInWorkoutFocus || showAccountModal || showGamificationModal || showOnboardingModal) return;
    if (!e.touches || e.touches.length !== 1) return;

    const touch = e.touches[0];
    const target = e.target;

    // Ignore horizontal swipe if initiated on interactive/scrollable controls or dialogs
    if (target && target.closest && target.closest('input, textarea, select, range, [data-no-swipe], .no-swipe, .overflow-x-auto, .overflow-x-scroll, .recharts-responsive-container, .recharts-wrapper, [role="dialog"], .modal-backdrop')) {
      touchStateRef.current = { isIgnored: true };
      return;
    }

    touchStateRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      currentX: touch.clientX,
      currentY: touch.clientY,
      startTime: Date.now(),
      isHorizontal: false,
      isVertical: false,
      isIgnored: false,
    };
  }, [isInWorkoutFocus, showAccountModal, showGamificationModal, showOnboardingModal]);

  const handleTouchMove = useCallback((e) => {
    const state = touchStateRef.current;
    if (!state || state.isIgnored || !e.touches || e.touches.length !== 1) return;

    const touch = e.touches[0];
    state.currentX = touch.clientX;
    state.currentY = touch.clientY;

    const dx = state.currentX - state.startX;
    const dy = state.currentY - state.startY;

    // Determine gesture direction
    if (!state.isHorizontal && !state.isVertical) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        state.isVertical = true;
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        state.isHorizontal = true;
        setIsSwiping(true);
      }
    }

    if (state.isHorizontal) {
      const currentIdx = MAIN_TABS.indexOf(activeTab);
      let offset = dx;
      // Rubber-band resistance at edges
      if ((currentIdx === 0 && dx > 0) || (currentIdx === MAIN_TABS.length - 1 && dx < 0)) {
        offset = dx * 0.25;
      } else {
        offset = dx * 0.75;
      }
      offset = Math.max(-130, Math.min(130, offset));
      setTouchOffset(offset);
    }
  }, [activeTab, MAIN_TABS]);

  const handleTouchEnd = useCallback(() => {
    const state = touchStateRef.current;
    if (!state || state.isIgnored) {
      touchStateRef.current = null;
      setTouchOffset(0);
      setIsSwiping(false);
      return;
    }

    if (state.isHorizontal) {
      const dx = state.currentX - state.startX;
      const elapsed = Date.now() - state.startTime;
      const velocity = dx / Math.max(1, elapsed); // px/ms
      const currentIdx = MAIN_TABS.indexOf(activeTab);

      if ((dx < -45 || velocity < -0.3) && currentIdx < MAIN_TABS.length - 1) {
        switchTab(MAIN_TABS[currentIdx + 1]);
        try { triggerHaptic('light'); } catch (e) {}
      } else if ((dx > 45 || velocity > 0.3) && currentIdx > 0) {
        switchTab(MAIN_TABS[currentIdx - 1]);
        try { triggerHaptic('light'); } catch (e) {}
      }
    }

    touchStateRef.current = null;
    setTouchOffset(0);
    setIsSwiping(false);
  }, [activeTab, MAIN_TABS, switchTab]);

  const navItems = useMemo(() => [
    {
      id: 'workout',
      label: 'Главная',
      render: (active) => (
        <svg 
          className="w-6 h-6 transition-transform" 
          viewBox="0 0 24 24" 
          fill={active ? "currentColor" : "none"} 
          stroke="currentColor" 
          strokeWidth={active ? "0" : "2"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6h-6v6H4a1 1 0 01-1-1v-9.5z" />
        </svg>
      )
    },
    {
      id: 'analytics',
      label: 'Анализ',
      render: (active) => (
        <svg 
          className="w-5 h-5 transition-transform" 
          viewBox="0 0 24 24" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={active ? "2.5" : "2"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M18 20V10M12 20V4M6 20v-6" />
        </svg>
      )
    },
    {
      id: 'history',
      label: 'История',
      render: (active) => (
        <svg 
          className="w-5 h-5 transition-transform" 
          viewBox="0 0 24 24" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={active ? "2.5" : "2"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      )
    },
    {
      id: 'exercises',
      label: 'База',
      render: (active) => (
        <div className="relative flex items-center justify-center">
          <svg 
            className="w-5 h-5 transition-transform" 
            viewBox="0 0 24 24" 
            fill="none" 
            stroke="currentColor" 
            strokeWidth={active ? "2.5" : "2"} 
            strokeLinecap="round" 
            strokeLinejoin="round"
          >
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15zM8 7h8M8 11h6" />
          </svg>
          {activeWorkout && (
            <span className="absolute -top-1.5 -right-2 w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse ring-2 ring-[var(--neu-surface)]" />
          )}
        </div>
      )
    },
    {
      id: 'profile',
      label: 'О себе',
      render: (active) => (
        <svg 
          className="w-5 h-5 transition-transform" 
          viewBox="0 0 24 24" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={active ? "2.5" : "2"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      )
    }
  ], [activeWorkout]);

  const isLocalOnboarded = (initialCachedProfile && initialCachedProfile.onboarding_completed === 1) || 
                           localStorage.getItem('gym_tracker_onboarded_' + currentUserId) === '1';

  useEffect(() => {
    loadAppData(!initialCachedProfile);
  }, []);

  const loadAppData = async (showSpinner = false) => {
    try {
      if (showSpinner && !initialCachedProfile) setLoading(true);
      const [exRes, activeRes, histRes, daysRes, guidesRes, profRes, progRes] = await Promise.all([
        fetch('/api/exercises'),
        fetch('/api/workouts/active'),
        fetch('/api/workouts?limit=50'),
        fetch('/api/coach/days'),
        fetch('/api/exercises/guides?v=' + Date.now()),
        fetch('/api/profile'),
        fetch('/api/coach/programs').catch(() => null)
      ]);

      const exData = await exRes.json().catch(() => []);
      const activeData = await activeRes.json().catch(() => null);
      let histData = await histRes.json().catch(() => []);
      let daysData = await daysRes.json().catch(() => []);
      const guidesData = await guidesRes.json().catch(() => ({}));
      let profData = await profRes.json().catch(() => null);

      if (profData && profData.telegram_chat_id) {
        try {
          localStorage.setItem('gym_tracker_chat_id', String(profData.telegram_chat_id));
        } catch (e) {}
      }

      // 🔄 SELF-HEALING SYNC FOR COLD SERVER STARTS:
      // If user finished onboarding on this device, but server woke up empty
      // (or reset due to sleep), seamlessly restore the saved profile to the server!
      const currentProfileToUse = (profData && profData.onboarding_completed === 1)
        ? profData
        : (initialCachedProfile || getCachedProfile());

      if (isLocalOnboarded && currentProfileToUse && (!profData || profData.onboarding_completed !== 1)) {
        console.log("⚡ [Self-Healing] Restoring profile from localStorage to server...");
        try {
          const syncRes = await fetch('/api/profile', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...currentProfileToUse,
              onboarding_completed: 1
            })
          });
          if (syncRes.ok) {
            profData = await syncRes.json();
            // Re-fetch coach days calculated with restored profile
            const dRes = await fetch('/api/coach/days');
            daysData = await dRes.json().catch(() => daysData);
          }
        } catch (syncErr) {
          console.warn("Profile sync warning:", syncErr);
        }
      }

      if (progRes && progRes.ok) {
        const progData = await progRes.json().catch(() => null);
        if (Array.isArray(progData) && progData.length > 0) {
          setCoachPrograms(progData);
        }
      }

      // 🔄 TWO-WAY WORKOUT SYNC & OFFLINE PERSISTENCE:
      let storedFullWorkouts = [];
      try {
        const rawLocal = localStorage.getItem('gym_tracker_full_workouts_' + currentUserId) || 
                         localStorage.getItem('gym_tracker_full_workouts_backup') || 
                         localStorage.getItem('gym_tracker_history_' + currentUserId) || '[]';
        storedFullWorkouts = JSON.parse(rawLocal) || [];
      } catch (e) {}

      // Combine server workouts with stored local workouts by start_time
      const mergedMap = new Map();
      (histData || []).forEach((w, srvIdx) => {
        if (w.start_time) {
          const wId = w.id || ('w_' + w.start_time.replace(/\D/g, ''));
          mergedMap.set(w.start_time, { ...w, id: wId });
        }
      });
      storedFullWorkouts.forEach((w, localIdx) => {
        if (!w.start_time) return;
        const wId = w.id || ('w_' + w.start_time.replace(/\D/g, ''));
        if (!mergedMap.has(w.start_time)) {
          mergedMap.set(w.start_time, { ...w, id: wId });
        } else {
          // If server workout has 0 sets or volume, but local has sets or volume, preserve local!
          const srv = mergedMap.get(w.start_time);
          const localSets = Array.isArray(w.sets) ? w.sets : [];
          const localVol = (typeof w.total_volume === 'number' && w.total_volume > 0)
            ? w.total_volume
            : localSets.reduce((sum, s) => sum + ((parseFloat(s.weight) || 0) * (parseInt(s.reps, 10) || 0)), 0);
          const srvVol = srv.total_volume || 0;
          const srvSets = srv.total_sets || 0;

          const merged = { ...srv, ...w };
          // Guaranteed stable ID: preserve server ID first, fallback to local/start_time
          merged.id = srv.id || w.id || wId;
          merged.total_volume = Math.max(srvVol, localVol);
          merged.total_sets = Math.max(srvSets, localSets.length, w.total_sets || 0);
          if (localSets.length > 0) {
            merged.sets = localSets;
          }
          mergedMap.set(w.start_time, merged);
        }
      });
      const combinedWorkouts = Array.from(mergedMap.values()).sort((a, b) => {
        const da = parseSafeDate(a.start_time);
        const db = parseSafeDate(b.start_time);
        return (db ? db.getTime() : 0) - (da ? da.getTime() : 0);
      });

      // If client has workouts that the server is missing or incomplete (0 sets/volume)
      const missingOrIncompleteOnServer = Array.from(mergedMap.values()).filter(localW => {
        const srv = (histData || []).find(s => {
          if (s.id && localW.id && String(s.id) === String(localW.id)) return true;
          if (s.start_time && localW.start_time) {
            const st1 = String(s.start_time).replace('T', ' ').replace('Z', '').substring(0, 19);
            const st2 = String(localW.start_time).replace('T', ' ').replace('Z', '').substring(0, 19);
            return st1 === st2;
          }
          return false;
        });
        if (!srv) return true;
        if ((!srv.total_volume || srv.total_volume === 0) && (localW.total_volume > 0 || (localW.sets && localW.sets.length > 0))) {
          return true;
        }
        return false;
      });

      const cleanWorkoutsToSync = missingOrIncompleteOnServer.map(w => ({
        id: (typeof w.id === 'number' || (typeof w.id === 'string' && /^\d+$/.test(w.id))) ? parseInt(w.id, 10) : null,
        title: w.title || 'Силовая тренировка',
        start_time: w.start_time,
        end_time: w.end_time || w.start_time,
        notes: w.notes || '',
        total_sets: w.total_sets || (w.sets ? w.sets.length : 0),
        total_volume: w.total_volume || 0,
        sets: (w.sets || []).map((s, idx) => ({
          exercise_name: s.exercise_name || s.name || 'Базовое упражнение',
          exercise_id: s.exercise_id || null,
          weight: parseFloat(s.weight) || 0,
          reps: parseInt(s.reps, 10) || 0,
          set_type: s.set_type || 'normal',
          set_number: s.set_number || (idx + 1),
          created_at: s.created_at || w.start_time
        }))
      }));

      if (cleanWorkoutsToSync.length > 0) {
        console.log(`⚡ [Self-Healing] Restoring/Updating ${cleanWorkoutsToSync.length} workouts to server...`);
        fetch('/api/workouts/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workouts: cleanWorkoutsToSync })
        }).then(res => {
          if (res.ok) {
            console.log(`✓ [Self-Healing] Successfully synced ${cleanWorkoutsToSync.length} workouts.`);
          } else {
            res.text().then(t => console.warn(`⚠️ [Self-Healing] Server returned error:`, t));
          }
        }).catch(syncErr => {
          console.warn("Workout sync warning:", syncErr);
        });
      }

      // 🔄 TWO-WAY NUTRITION SYNC (PERSIST MEALS ACROSS REDEPLOYS & COLD RESTARTS):
      try {
        const localNutritionMeals = getStoredNutritionMeals(currentUserId);
        if (localNutritionMeals.length > 0) {
          fetch('/api/nutrition/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-telegram-user-id': currentUserId
            },
            body: JSON.stringify({ meals: localNutritionMeals })
          }).then(res => res.ok ? res.json() : null).then(syncData => {
            if (syncData && Array.isArray(syncData.all_meals)) {
              saveStoredNutritionMeals(currentUserId, syncData.all_meals);
            }
          }).catch(() => {});
        }
      } catch (nutrErr) {}

      // Update local cache with combined list
      try {
        localStorage.setItem('gym_tracker_full_workouts_' + currentUserId, JSON.stringify(combinedWorkouts));
        localStorage.setItem('gym_tracker_full_workouts_backup', JSON.stringify(combinedWorkouts));
        localStorage.setItem('gym_tracker_history_' + currentUserId, JSON.stringify(combinedWorkouts));
      } catch (e) {}

      histData = combinedWorkouts;

      setExercises(exData || []);
      setActiveWorkout(activeData || null);
      setHistoryWorkouts(histData || []);
      setCoachDays(daysData || []);
      setExerciseGuides(guidesData || {});

      const finalProfile = (profData && profData.onboarding_completed === 1) 
        ? profData 
        : currentProfileToUse;

      setUserProfile(finalProfile);
      if (finalProfile && finalProfile.onboarding_completed === 1) {
        try {
          localStorage.setItem('gym_tracker_user_profile_' + currentUserId, JSON.stringify(finalProfile));
          localStorage.setItem('gym_tracker_onboarded_' + currentUserId, '1');
        } catch (e) {}
      }
    } catch (err) {
      console.error('Error loading data:', err);
      const cached = getCachedProfile();
      if (cached) setUserProfile(cached);
    } finally {
      setLoading(false);
    }
  };
  
  const hasOnboarded = isLocalOnboarded || (userProfile && userProfile.onboarding_completed === 1);
  const needsOnboarding = showOnboardingModal || !hasOnboarded;

  if (loading && !hasOnboarded) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-gym-950 text-slate-100 p-6 space-y-4 safe-top safe-bottom">
        <div className="relative flex items-center justify-center">
          <div className="w-20 h-20 border-4 border-sky-500/20 border-t-sky-400 rounded-3xl animate-spin absolute -inset-1"></div>
          <img src="/static/app-icon.png" alt="GymTracker" className="w-16 h-16 rounded-2xl shadow-2xl relative z-10 border border-gym-700/80 object-cover" />
        </div>
        <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">Загрузка GymTracker...</p>
      </div>
    );
  }

  if (needsOnboarding || showOnboardingModal) {
    return (
      <OnboardingScreen
        initialProfile={userProfile}
        onComplete={(updated) => {
          setUserProfile(updated);
          setShowOnboardingModal(false);
          loadAppData(true);
        }}
        onCancel={() => setShowOnboardingModal(false)}
      />
    );
  }

  return (
    <div className={`flex flex-col min-h-screen bg-[var(--neu-base)] text-slate-800 dark:text-slate-100 font-sans select-none ${isInWorkoutFocus ? 'pb-safe-bottom pb-4' : 'safe-pb-nav'}`}>
      {/* Top Header: Hidden in workout focus mode to maximize vertical space */}
      {/* Top Header: Strava Athletic Layout (100% responsive, never overflows) */}
      {!isInWorkoutFocus && (
        <header className="sticky top-0 z-40 px-3.5 pb-2.5 flex items-center justify-between safe-header bg-[var(--neu-surface)] border-b border-[var(--neu-border)] shadow-sm">
          {/* Left Brand block */}
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="relative shrink-0">
              <img 
                src="/static/app-icon.png" 
                alt="GymTracker" 
                className="w-8 h-8 rounded-xl object-cover border border-white/10 shadow-sm" 
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#22e584] ring-2 ring-[var(--neu-surface)] animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-1.5">
                <h1 className="text-sm font-black tracking-tight text-slate-800 dark:text-white uppercase font-sans">
                  ONLYFITS
                </h1>
                <span className="text-[9px] text-[#22e584] font-black uppercase tracking-wider px-1.5 py-0.2 rounded bg-[#22e584]/15 border border-[#22e584]/30">Coach</span>
              </div>
              <p className="text-[8.5px] text-slate-500 dark:text-zinc-400 font-bold uppercase tracking-wider truncate">
                Workout & Nutrition
              </p>
            </div>
          </div>

          {/* Right Action block: only 2 compact, high-contrast pills */}
          <div className="flex items-center space-x-1.5 shrink-0">
            {activeWorkout ? (
              <button 
                onClick={() => { setIsMinimized(false); switchTab('workout'); }}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-[#22e584] to-[#10b981] text-black font-black text-xs shadow-md shadow-[#22e584]/30 active:scale-95 transition"
              >
                <span className="w-2 h-2 rounded-full bg-black animate-pulse" />
                <span className="tracking-wide">В зале ▶</span>
              </button>
            ) : null}

            {/* Gamification Rank & FitPoints Pill */}
            <button
              type="button"
              onClick={() => setShowGamificationModal(true)}
              className="px-2.5 py-1 rounded-full neu-btn flex items-center space-x-1.5 font-mono transition active:scale-95 text-[var(--neu-text-primary)]"
              title="Ранг атлета и система опыта"
            >
              <span>{getTierDetails(userProfile?.tier).icon}</span>
              <span className="text-[11px] font-black text-slate-800 dark:text-white">
                {userProfile?.level || 1}
              </span>
              <span className="text-[10px] text-[#fc4c02] font-bold">
                ⚡{userProfile?.fitpoints || 0}
              </span>
            </button>

            {/* Profile & Settings Pill */}
            <button
              type="button"
              onClick={() => switchTab('profile')}
              className="px-2.5 py-1 rounded-full neu-btn flex items-center space-x-1 font-mono transition active:scale-95 text-[var(--neu-text-primary)]"
              title="Профиль и настройки"
            >
              <span className="text-[11px] font-bold">{userProfile?.weight || 80} кг</span>
              <span className="text-[11px] opacity-75">⚙️</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Content Area with Swipe Gestures & Slide Animations */}
      <main 
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className={`flex-1 max-w-lg mx-auto w-full px-3.5 ${isInWorkoutFocus ? 'pt-safe-top pt-2' : 'pt-2'} overflow-x-hidden`}
        style={touchOffset !== 0 ? {
          transform: `translate3d(${touchOffset}px, 0, 0)`,
          transition: isSwiping ? 'none' : 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)'
        } : undefined}
      >
        <div key={activeTab} className={slideDirection === 'forward' ? 'yt-slide-forward' : 'yt-slide-backward'}>
          {activeTab === 'workout' && (
            <GuidedWorkoutScreen 
              activeWorkout={activeWorkout} 
              exercises={exercises} 
              coachDays={coachDays}
              coachPrograms={coachPrograms}
              exerciseGuides={exerciseGuides}
              userProfile={userProfile}
              onRefresh={loadAppData}
              onMinimize={() => setIsMinimized(true)}
              isMinimized={isMinimized}
              onMaximize={() => setIsMinimized(false)}
              theme={theme}
              onToggleTheme={toggleTheme}
              workouts={historyWorkouts}
              onNavigateTab={switchTab}
              onOpenGamification={() => setShowGamificationModal(true)}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsScreen exercises={exercises} theme={theme} />
          )}

          {activeTab === 'history' && (
            <HistoryScreen workouts={historyWorkouts} exercises={exercises} onRefresh={loadAppData} theme={theme} />
          )}

          {activeTab === 'exercises' && (
            <ExercisesScreen exercises={exercises} exerciseGuides={exerciseGuides} onRefresh={loadAppData} theme={theme} />
          )}

          {activeTab === 'profile' && (
            <ProfileScreen 
              profile={userProfile} 
              theme={theme}
              onToggleTheme={toggleTheme}
              onOpenAccountModal={() => setShowAccountModal(true)}
              onOpenGamification={() => setShowGamificationModal(true)}
              onUpdateProfile={(updated) => {
                setUserProfile(updated);
                try {
                  localStorage.setItem('gym_tracker_user_profile_' + getTelegramUser().id, JSON.stringify(updated));
                } catch (e) {}
                loadAppData();
              }} 
              onRestartOnboarding={() => {
                try {
                  localStorage.removeItem('gym_tracker_onboarded_' + getTelegramUser().id);
                  localStorage.removeItem('gym_tracker_user_profile_' + getTelegramUser().id);
                } catch (e) {}
                setShowOnboardingModal(true);
              }}
            />
          )}
        </div>
      </main>

      {/* Bottom Fixed Navigation Bar (YouTube Floating Pill Style, Hidden during active workout focus) */}
      {!isInWorkoutFocus && (
        <nav className="safe-dock-bar" aria-label="YouTube Navigation Dock">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'workout') {
                    setIsMinimized(false);
                  }
                  switchTab(item.id);
                  try { triggerHaptic('light'); } catch (e) {}
                }}
                className="relative flex-1 h-full flex items-center justify-center py-1 cursor-pointer focus:outline-none select-none"
                title={item.label}
                aria-label={item.label}
              >
                <div className={`flex items-center justify-center w-14 h-9 rounded-full transition-all duration-200 ${
                  isActive 
                    ? 'yt-nav-active-pill' 
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-black dark:hover:text-white opacity-70 hover:opacity-100 active:scale-95'
                }`}>
                  {item.render(isActive)}
                </div>
              </button>
            );
          })}
        </nav>
      )}

      {/* Onlyfits Floating Action Button (FAB) */}
      {!isInWorkoutFocus && (
        <OnlyfitsFAB
          onStartWorkout={() => {
            setIsMinimized(false);
            switchTab('workout');
          }}
          onOpenNutrition={(tab) => {
            setNutritionModalTab(tab || 'scanner');
            setShowNutritionModal(true);
          }}
          onOpenMetrics={() => {
            setIsMinimized(false);
            switchTab('workout');
          }}
        />
      )}

      {showNutritionModal && (
        <FoodPhotoAnalysisModal
          isOpen={showNutritionModal}
          onClose={() => setShowNutritionModal(false)}
          userProfile={userProfile}
          initialTab={nutritionModalTab}
          onMealLogged={() => loadAppData(false)}
        />
      )}

      {/* Account & PWA Modal */}
      <AccountModal 
        isOpen={showAccountModal} 
        onClose={() => setShowAccountModal(false)} 
        userProfile={userProfile} 
        onUserChanged={() => loadAppData(true)} 
      />

      {/* Athlete Gamification & XP Ranks Modal */}
      <GamificationInfoModal 
        isOpen={showGamificationModal} 
        onClose={() => setShowGamificationModal(false)} 
        profile={userProfile} 
      />
    </div>
  );
}

function NavButton({ active, onClick, icon, label, badge }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative flex-1 h-full flex items-center justify-center py-1 cursor-pointer focus:outline-none select-none"
      title={label}
      aria-label={label}
    >
      <div className={`flex items-center justify-center w-14 h-9 rounded-full transition-all duration-200 ${
        active
          ? 'yt-nav-active-pill'
          : 'text-zinc-600 dark:text-zinc-300 hover:text-black dark:hover:text-white opacity-70 hover:opacity-100 active:scale-95'
      }`}>
        <div className="relative flex items-center justify-center">
          {icon}
          {badge && (
            <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-red-500 animate-pulse ring-2 ring-[var(--neu-surface)]" />
          )}
        </div>
      </div>
    </button>
  );
}

// ==========================================
// 🚀 FULLY GUIDED WORKOUT SCREEN (STEP-BY-STEP FLOW)
// ==========================================
function GuidedWorkoutScreen({ activeWorkout, exercises, coachDays, coachPrograms = ONLYFITS_PROGRAMS_META, exerciseGuides = {}, userProfile, onRefresh, onMinimize, isMinimized = false, onMaximize, theme, onToggleTheme, workouts = [], onNavigateTab, onOpenGamification }) {
  // Navigation inside the plan
  const [currentPlanIndex, setCurrentPlanIndex] = useState(0);
  const [selectedVariant, setSelectedVariant] = useState('a');
  const [selectedPeriodizationWeek, setSelectedPeriodizationWeek] = useState(() => {
    try {
      const saved = localStorage.getItem('gym_tracker_periodization_week');
      return saved ? parseInt(saved, 10) : 1;
    } catch (e) {
      return 1;
    }
  });

  // Onlyfits Program Selection States
  const [selectedProgramId, setSelectedProgramId] = useState('fullbody');
  const [selectedDifficulty, setSelectedDifficulty] = useState('all');
  const [selectedMuscleFocus, setSelectedMuscleFocus] = useState('All');
  const [selectedDayKey, setSelectedDayKey] = useState('fullbody_1');
  const [warmupCollapsed, setWarmupCollapsed] = useState(false);
  const [showPplPeriodization, setShowPplPeriodization] = useState(false);
  const [showCatalogFilters, setShowCatalogFilters] = useState(false);

  const handleSelectWeek = (w) => {
    setSelectedPeriodizationWeek(w);
    try {
      localStorage.setItem('gym_tracker_periodization_week', String(w));
    } catch (e) {}
  };

  const [selectedDayType, setSelectedDayType] = useState(() => {
    const rec = coachDays.find(d => d.is_recommended);
    return rec?.type || 'push';
  });
  const [workoutViewMode, setWorkoutViewMode] = useState('visual'); // 'visual' | 'list'
  const [previewGuideEx, setPreviewGuideEx] = useState(null);
  const [showNutritionModal, setShowNutritionModal] = useState(false);
  const [nutritionModalTab, setNutritionModalTab] = useState('manual');
  const [nutritionRefreshKey, setNutritionRefreshKey] = useState(0);
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [showVideoModal, setShowVideoModal] = useState(false);
  const [showCoachTip, setShowCoachTip] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [weight, setWeight] = useState(20);
  const [reps, setReps] = useState(10);
  const [setType, setSetType] = useState('normal'); // 'normal' | 'warmup' | 'drop' | 'failure'
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [workoutDuration, setWorkoutDuration] = useState(0);
  const [editingSet, setEditingSet] = useState(null);
  const [finishResultModal, setFinishResultModal] = useState(null);

  // Auto-switch variant & day tab if coach recommends
  useEffect(() => {
    const rec = coachDays.find(d => d.is_recommended);
    if (rec?.type) {
      setSelectedDayType(rec.type);
    }
    if (rec?.variant) {
      setSelectedVariant(rec.variant);
    }
    if (rec?.recommended_periodization_week && rec?.variant === 'c') {
      if (rec.periodization_week) {
        setSelectedPeriodizationWeek(rec.periodization_week);
      }
    }
  }, [coachDays]);

  // Rest Timer State (Timestamp-backed for 100% background accuracy)
  const [restSecondsLeft, setRestSecondsLeft] = useState(0);
  const [restActive, setRestActive] = useState(false);
  const [restPreset, setRestPreset] = useState(90);
  const [restReason, setRestReason] = useState('');
  const [restBadge, setRestBadge] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [botPushEnabled, setBotPushEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('gym_tracker_bot_push_enabled');
      return saved !== null ? saved === 'true' : true;
    } catch (e) {
      return true;
    }
  });
  const [showWarmupModal, setShowWarmupModal] = useState(false);

  // List of planned exercises for today's session
  const plannedList = activeWorkout?.planned_exercises || [];

  // Group finished sets by exercise name
  const setsByExercise = useMemo(() => {
    if (!activeWorkout) return {};
    return activeWorkout.sets.reduce((acc, s) => {
      acc[s.exercise_name] = acc[s.exercise_name] || [];
      acc[s.exercise_name].push(s);
      return acc;
    }, {});
  }, [activeWorkout]);

  // Current active exercise in the plan
  const currentPlanEx = plannedList[currentPlanIndex] || plannedList[0];
  const currentSets = setsByExercise[currentPlanEx?.name] || [];
  const currentWorkingSets = currentSets.filter((s, idx) => {
    if ((s.set_type || 'normal') === 'warmup') return false;
    const bW = parseFloat(currentPlanEx?.recommended_weight) || 20;
    if (idx === 0 && bW >= 30 && parseFloat(s.weight) <= bW * 0.6) return false;
    return true;
  });
  const currentWorkingCount = currentWorkingSets.length;

  // Dynamic advice for the upcoming set based on performance in previous sets
  const nextSetAdvice = useMemo(() => {
    return calculateNextSetAdvice(currentPlanEx, currentSets, userProfile);
  }, [currentPlanEx, currentSets, userProfile]);

  // Auto-fill weight when currentPlanIndex changes or exercise is switched
  useEffect(() => {
    if (currentPlanEx) {
      const curSets = setsByExercise[currentPlanEx.name] || [];
      const isBw = isBodyweightExercise(currentPlanEx.name);
      const defaultW = (currentPlanEx.recommended_weight !== undefined && currentPlanEx.recommended_weight !== null)
        ? currentPlanEx.recommended_weight
        : (isBw ? 0 : 20);
      const bW = parseFloat(defaultW) || 20;

      const wSets = curSets.filter((s, idx) => {
        if ((s.set_type || 'normal') === 'warmup') return false;
        if (idx === 0 && bW >= 30 && parseFloat(s.weight) <= bW * 0.6) return false;
        return true;
      });
      
      setSetType('normal');

      if (wSets.length > 0) {
        const adv = calculateNextSetAdvice(currentPlanEx, curSets, userProfile);
        if (adv && adv.recWeight !== undefined && adv.recWeight !== null) {
          setWeight(adv.recWeight);
          setReps(adv.recReps);
        }
      } else {
        setWeight(defaultW);
        const targetRepsNum = parseInt(currentPlanEx.target_reps?.split('–')[1] || currentPlanEx.target_reps?.split('-')[0] || 10);
        setReps(targetRepsNum || 10);
      }
    }
  }, [currentPlanIndex, activeWorkout?.id, setsByExercise[currentPlanEx?.name]?.length]);

  // Workout Session Duration Timer (Guaranteed 0-start & background persistent)
  useEffect(() => {
    if (!activeWorkout) return;
    const storageKey = 'gym_tracker_active_start_' + activeWorkout.id;
    let startTime = null;
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) startTime = parseInt(stored, 10);
    } catch (e) {}

    if (!startTime || isNaN(startTime)) {
      let st = activeWorkout.start_time;
      if (typeof st === 'string' && !st.endsWith('Z') && !st.includes('+')) {
        const utcDate = new Date(st.replace(' ', 'T') + 'Z');
        if (!isNaN(utcDate.getTime())) {
          startTime = utcDate.getTime();
        }
      }
      if (!startTime) {
        const sDate = parseSafeDate(st);
        startTime = sDate ? sDate.getTime() : Date.now();
      }

      // Timezone safeguard: if calculated elapsed time is >= 4 hours (e.g. 300 minutes UTC+5 offset)
      // on a freshly opened or 0-set workout, reset start to now so it starts from 00:00!
      const now = Date.now();
      const elapsed = Math.floor((now - startTime) / 1000);
      if (elapsed >= 14400 && (!activeWorkout.sets || activeWorkout.sets.length <= 1)) {
        startTime = now;
      }

      try {
        localStorage.setItem(storageKey, String(startTime));
      } catch (e) {}
    }

    const updateTimer = () => {
      const now = Date.now();
      setWorkoutDuration(Math.max(0, Math.floor((now - startTime) / 1000)));
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [activeWorkout?.id, activeWorkout?.start_time]);

  // Restore running rest timer from localStorage on mount (e.g. if WebApp was minimized)
  useEffect(() => {
    try {
      const targetStr = localStorage.getItem('gym_tracker_rest_end');
      if (targetStr) {
        const target = parseInt(targetStr, 10);
        const rem = Math.max(0, Math.ceil((target - Date.now()) / 1000));
        if (rem > 0) {
          setRestSecondsLeft(rem);
          setRestActive(true);
          const rReason = localStorage.getItem('gym_tracker_rest_reason') || '';
          const rBadge = localStorage.getItem('gym_tracker_rest_badge') || '';
          const rTotal = parseInt(localStorage.getItem('gym_tracker_rest_total') || '90', 10);
          setRestReason(rReason);
          setRestBadge(rBadge);
          setRestPreset(rTotal);
        } else {
          localStorage.removeItem('gym_tracker_rest_end');
        }
      }
    } catch (e) {}
  }, []);

  // Rest Timer Countdown (Timestamp-based: works 100% in background / screen off)
  useEffect(() => {
    if (!restActive) {
      stopBackgroundAudioKeepalive();
      try {
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: 'CANCEL_REST_NOTIFICATION' });
        }
      } catch (e) {}
      return;
    }

    // Start silent audio keepalive to prevent mobile OS from freezing JS timers in background
    startBackgroundAudioKeepalive();

    // Schedule native background notification in Service Worker
    try {
      const targetStr = localStorage.getItem('gym_tracker_rest_end');
      if (targetStr && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
        const ms = Math.max(0, parseInt(targetStr, 10) - Date.now());
        navigator.serviceWorker.controller.postMessage({
          type: 'SCHEDULE_REST_NOTIFICATION',
          delayMs: ms,
          title: 'GymTracker ⏱️ Отдых окончен!',
          body: `Пора на следующий подход: ${currentPlanEx?.name || 'упражнение'} 💪`
        });
      }
    } catch (e) {}

    const checkRest = () => {
      const targetStr = localStorage.getItem('gym_tracker_rest_end');
      if (!targetStr) {
        setRestActive(false);
        setRestSecondsLeft(0);
        stopBackgroundAudioKeepalive();
        return;
      }
      const target = parseInt(targetStr, 10);
      const remaining = Math.max(0, Math.ceil((target - Date.now()) / 1000));
      const overdueMs = Date.now() - target;
      setRestSecondsLeft(remaining);

      if (remaining <= 0) {
        setRestActive(false);
        stopBackgroundAudioKeepalive();
        try {
          if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage({ type: 'CANCEL_REST_NOTIFICATION' });
          }
          localStorage.removeItem('gym_tracker_rest_end');
          localStorage.removeItem('gym_tracker_rest_total');
          localStorage.removeItem('gym_tracker_rest_reason');
          localStorage.removeItem('gym_tracker_rest_badge');
        } catch (e) {}

        triggerHaptic('success');
        if (navigator.vibrate) navigator.vibrate([250, 100, 250, 100, 400]);

        // Only play chime sound if the timer expired just now (within 3.5 seconds)
        if (soundEnabled && overdueMs < 3500) {
          playChimeSound();
        }

        // Browser Web Notification via ServiceWorker if supported
        try {
          if ('Notification' in window && Notification.permission === 'granted') {
            if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
              navigator.serviceWorker.ready.then(reg => {
                reg.showNotification('GymTracker ⏱️ Отдых окончен!', {
                  body: `Пора на следующий подход: ${currentPlanEx?.name || 'упражнение'} 💪`,
                  icon: '/static/icon-192.png',
                  badge: '/static/icon-192.png',
                  vibrate: [300, 100, 300, 100, 300],
                  tag: 'rest-timer',
                  renotify: true,
                  requireInteraction: true
                });
              }).catch(() => {
                try { new Notification('GymTracker ⏱️ Отдых окончен!', { body: `Пора на следующий подход: ${currentPlanEx?.name || 'упражнение'} 💪`, icon: '/static/icon-192.png' }); } catch (e) {}
              });
            } else {
              try { new Notification('GymTracker ⏱️ Отдых окончен!', { body: `Пора на следующий подход: ${currentPlanEx?.name || 'упражнение'} 💪`, icon: '/static/icon-192.png' }); } catch (e) {}
            }
          }
        } catch (e) {}
      }
    };

    checkRest();
    const interval = setInterval(checkRest, 500);

    const onVisibilityOrFocus = () => {
      checkRest();
    };

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    return () => {
      clearInterval(interval);
      stopBackgroundAudioKeepalive();
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, [restActive, soundEnabled]);

  // Server-side Telegram Bot Audible Push Notification
  const scheduleBotRestPush = (seconds, exName, nextSet, targetSets, recW, recR) => {
    if (!botPushEnabled || seconds <= 0) return;
    try {
      const u = getTelegramUser();
      let tgUserId = window.Telegram?.WebApp?.initDataUnsafe?.user?.id ||
                     userProfile?.telegram_chat_id ||
                     (parseInt(localStorage.getItem('gym_tracker_chat_id') || '0', 10) || null);
      if (!tgUserId && u?.id) {
        if (u.id.startsWith('tg_') && /^\d+$/.test(u.id.substring(3))) {
          tgUserId = parseInt(u.id.substring(3), 10);
        } else if (/^\d+$/.test(u.id)) {
          tgUserId = parseInt(u.id, 10);
        }
      }
      if (!tgUserId) {
        tgUserId = 591306946; // Fallback for standalone PWA web application
      }
      fetch('/api/timer/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          duration_seconds: seconds,
          exercise_name: exName || currentPlanEx?.name || 'Следующий подход',
          next_set_num: nextSet || (currentWorkingCount + 1),
          target_sets: targetSets || currentPlanEx?.target_sets || 3,
          rec_weight: recW !== undefined ? parseFloat(recW) : parseFloat(weight),
          rec_reps: recR !== undefined ? parseInt(recR, 10) : parseInt(reps, 10),
          telegram_chat_id: tgUserId || null
        })
      }).catch(() => {});
    } catch (e) {}
  };

  const cancelBotRestPush = () => {
    try {
      const u = getTelegramUser();
      let tgUserId = window.Telegram?.WebApp?.initDataUnsafe?.user?.id ||
                     userProfile?.telegram_chat_id ||
                     (parseInt(localStorage.getItem('gym_tracker_chat_id') || '0', 10) || null);
      if (!tgUserId && u?.id) {
        if (u.id.startsWith('tg_') && /^\d+$/.test(u.id.substring(3))) {
          tgUserId = parseInt(u.id.substring(3), 10);
        } else if (/^\d+$/.test(u.id)) {
          tgUserId = parseInt(u.id, 10);
        }
      }
      fetch('/api/timer/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegram_chat_id: tgUserId || null })
      }).catch(() => {});
    } catch (e) {}
  };

  const adjustRestTime = (secondsDelta) => {
    triggerHaptic('light');
    const targetStr = localStorage.getItem('gym_tracker_rest_end');
    const currentTarget = targetStr ? parseInt(targetStr, 10) : (Date.now() + restSecondsLeft * 1000);
    const newTarget = Math.max(Date.now(), currentTarget + secondsDelta * 1000);
    const newRemaining = Math.max(0, Math.ceil((newTarget - Date.now()) / 1000));
    
    try {
      localStorage.setItem('gym_tracker_rest_end', String(newTarget));
    } catch (e) {}

    setRestSecondsLeft(newRemaining);
    if (newRemaining > restPreset) {
      setRestPreset(newRemaining);
      try { localStorage.setItem('gym_tracker_rest_total', String(newRemaining)); } catch (e) {}
    }

    if (newRemaining > 0) {
      scheduleBotRestPush(newRemaining, currentPlanEx?.name, currentWorkingCount + 1, currentPlanEx?.target_sets, weight, reps);
    } else {
      cancelBotRestPush();
    }
  };

  const setFixedRestTime = (seconds) => {
    triggerHaptic('light');
    const newTarget = Date.now() + seconds * 1000;
    try {
      localStorage.setItem('gym_tracker_rest_end', String(newTarget));
      localStorage.setItem('gym_tracker_rest_total', String(seconds));
    } catch (e) {}
    setRestPreset(seconds);
    setRestSecondsLeft(seconds);
    setRestActive(true);
    scheduleBotRestPush(seconds, currentPlanEx?.name, currentWorkingCount + 1, currentPlanEx?.target_sets, weight, reps);
  };

  const cancelRestTimer = () => {
    triggerHaptic('light');
    setRestActive(false);
    setRestSecondsLeft(0);
    cancelBotRestPush();
    try {
      localStorage.removeItem('gym_tracker_rest_end');
      localStorage.removeItem('gym_tracker_rest_total');
      localStorage.removeItem('gym_tracker_rest_reason');
      localStorage.removeItem('gym_tracker_rest_badge');
    } catch (e) {}
  };

  // Log warmup set without altering working weight state!
  const handleLogWarmupSet = async (warmupW, warmupR) => {
    if (!activeWorkout || !currentPlanEx) return;
    const match = exercises.find(e => e.name.toLowerCase() === currentPlanEx.name.toLowerCase());
    const exId = match ? match.id : exercises[0]?.id;
    try {
      const res = await fetch(`/api/workouts/${activeWorkout.id}/sets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exercise_id: exId,
          weight: parseFloat(warmupW),
          reps: parseInt(warmupR, 10),
          set_type: 'warmup'
        })
      });
      if (res.ok) {
        try { triggerHaptic('success'); } catch (e) {}
        const duration = 45;
        const targetEndTime = Date.now() + duration * 1000;
        try {
          localStorage.setItem('gym_tracker_rest_end', String(targetEndTime));
          localStorage.setItem('gym_tracker_rest_total', String(duration));
          localStorage.setItem('gym_tracker_rest_reason', 'Отдых после разминки');
          localStorage.setItem('gym_tracker_rest_badge', 'Разминка');
        } catch (e) {}
        setRestPreset(duration);
        setRestSecondsLeft(duration);
        setRestReason('Отдых после разминки');
        setRestBadge('Разминка');
        setRestActive(true);
        onRefresh();
      }
    } catch (e) {
      alert('Ошибка при сохранении разминки');
    }
  };

  // Start selected day with variant, periodization week, day_key, and program_id
  const handleStartDay = async (dayType, variant = 'a', week = 1, dayKey = null, programId = null) => {
    try {
      const res = await fetch('/api/coach/start-day', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          day_type: dayType,
          variant: variant,
          week: week,
          day_key: dayKey,
          program_id: programId
        })
      });
      if (res.ok) {
        setCurrentPlanIndex(0);
        onRefresh();
      } else {
        alert('Ошибка при запуске тренировки');
      }
    } catch (e) {
      alert('Ошибка соединения с сервером');
    }
  };

  // Swap exercise in active workout
  const handleSwapExercise = async (oldName, newName) => {
    try {
      const res = await fetch(`/api/workouts/${activeWorkout.id}/swap-exercise`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          old_exercise_name: oldName,
          new_exercise_name: newName
        })
      });
      if (res.ok) {
        onRefresh();
      } else {
        alert('Ошибка при замене упражнения');
      }
    } catch (e) {
      alert('Ошибка соединения при замене упражнения');
    }
  };

  // Finish workout
  const handleFinishWorkout = async () => {
    if (!confirm('Завершить тренировку и сохранить результаты?')) return;
    cancelBotRestPush();
    try {
      const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const finishedSets = (activeWorkout.sets || []).map((s, sIdx) => ({
        exercise_name: s.exercise_name || s.name || 'Базовое упражнение',
        exercise_id: s.exercise_id || null,
        weight: parseFloat(s.weight) || 0,
        reps: parseInt(s.reps, 10) || 0,
        set_type: s.set_type || 'normal',
        set_number: s.set_number || (sIdx + 1),
        created_at: s.created_at || nowStr
      }));
      const totalVol = finishedSets.reduce((sum, s) => sum + (s.weight * s.reps), 0);
      const finishedWorkoutObj = {
        id: activeWorkout.id,
        title: activeWorkout.title || 'Силовая тренировка',
        start_time: activeWorkout.start_time || nowStr,
        end_time: nowStr,
        notes: activeWorkout.notes || '',
        total_sets: finishedSets.length,
        total_volume: totalVol,
        sets: finishedSets
      };

      try {
        const uId = getTelegramUser().id;
        const uKey = 'gym_tracker_full_workouts_' + uId;
        const prevStored = JSON.parse(localStorage.getItem(uKey) || '[]');
        const updatedStored = [finishedWorkoutObj, ...prevStored.filter(w => w.start_time !== finishedWorkoutObj.start_time)];
        localStorage.setItem(uKey, JSON.stringify(updatedStored));
        localStorage.setItem('gym_tracker_full_workouts_backup', JSON.stringify(updatedStored));
      } catch (storageErr) {
        console.warn('Local workout backup error:', storageErr);
      }

      const u = getTelegramUser();
      let tgUserId = window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
      if (!tgUserId && u?.id) {
        if (u.id.startsWith('tg_') && /^\d+$/.test(u.id.substring(3))) {
          tgUserId = parseInt(u.id.substring(3), 10);
        } else if (/^\d+$/.test(u.id)) {
          tgUserId = parseInt(u.id, 10);
        }
      }
      const res = await fetch(`/api/workouts/${activeWorkout.id}/finish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegram_chat_id: tgUserId || null,
          sets: finishedSets
        })
      });
      if (res.ok) {
        const finishData = await res.json();
        try { localStorage.removeItem('gym_tracker_active_start_' + activeWorkout.id); } catch (e) {}
        try { playChimeSound(); } catch (e) {}

        // Double guarantee: ensure full workout is synced to database
        fetch('/api/workouts/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workouts: [finishedWorkoutObj] })
        }).catch(() => {});

        setFinishResultModal(finishData);
        onRefresh();
      }
    } catch (e) {
      alert('Ошибка при завершении');
    }
  };

  const handleDiscardWorkout = async () => {
    if (!confirm('Отменить и удалить текущую тренировку? Все данные этой сессии будут сброшены.')) return;
    cancelBotRestPush();
    try {
      const res = await fetch(`/api/workouts/${activeWorkout.id}`, { method: 'DELETE' });
      if (res.ok) {
        try {
          localStorage.removeItem('gym_tracker_active_start_' + activeWorkout.id);
          const uId = getTelegramUser().id;
          const uKey = 'gym_tracker_full_workouts_' + uId;
          const raw = localStorage.getItem(uKey) || localStorage.getItem('gym_tracker_full_workouts_backup') || '[]';
          const list = JSON.parse(raw);
          const filtered = list.filter(w => w.id !== activeWorkout.id && w.start_time !== activeWorkout.start_time);
          localStorage.setItem(uKey, JSON.stringify(filtered));
          localStorage.setItem('gym_tracker_full_workouts_backup', JSON.stringify(filtered));
          localStorage.setItem('gym_tracker_history_' + uId, JSON.stringify(filtered));
        } catch (e) {}
        triggerHaptic('warning');
        onRefresh();
      } else {
        alert('Не удалось сбросить тренировку');
      }
    } catch (e) {
      alert('Ошибка соединения при сбросе тренировки');
    }
  };

  // Add Set with automatic step progression & dynamic set advice
  const handleAddSet = async () => {
    if (!activeWorkout || !currentPlanEx) return;
    setIsSubmitting(true);

    // Find DB exercise ID
    const match = exercises.find(e => e.name.toLowerCase() === currentPlanEx.name.toLowerCase());
    const exId = match ? match.id : exercises[0]?.id;

    const loggedWeight = parseFloat(weight);
    const loggedReps = parseInt(reps, 10);
    const loggedType = setType;

    try {
      const res = await fetch(`/api/workouts/${activeWorkout.id}/sets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exercise_id: exId,
          weight: loggedWeight,
          reps: loggedReps,
          set_type: loggedType
        })
      });

      if (res.ok) {
        const isWarmup = loggedType === 'warmup';
        const currentSets = setsByExercise[currentPlanEx.name] || [];
        const updatedSetsForEx = [...currentSets, {
          weight: loggedWeight,
          reps: loggedReps,
          set_type: loggedType,
          set_number: currentSets.length + 1
        }];

        const prevWorkingCount = currentSets.filter(s => (s.set_type || 'normal') !== 'warmup').length;
        const newWorkingCount = prevWorkingCount + (!isWarmup ? 1 : 0);

        // 1. Calculate Adaptive Rest & Start Background-Resistant Timer
        const restInfo = getAdaptiveRestInfo(currentPlanEx.name, loggedType, loggedReps, userProfile?.fitness_goal);
        const duration = restInfo.duration;
        const targetEndTime = Date.now() + duration * 1000;
        
        try {
          localStorage.setItem('gym_tracker_rest_end', String(targetEndTime));
          localStorage.setItem('gym_tracker_rest_total', String(duration));
          localStorage.setItem('gym_tracker_rest_reason', restInfo.reason);
          localStorage.setItem('gym_tracker_rest_badge', restInfo.badge);
        } catch (e) {}

        setRestPreset(duration);
        setRestSecondsLeft(duration);
        setRestReason(restInfo.reason);
        setRestBadge(restInfo.badge);
        setRestActive(true);

        // Request notification permission if first time
        try {
          if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission().catch(() => {});
          }
        } catch (e) {}

        // 2. Dynamic Next Set Weight Recommendation
        let nextWeightToRec = loggedWeight;
        let nextRepsToRec = loggedReps;

        if (isWarmup) {
          setSetType('normal');
          if (currentPlanEx.recommended_weight !== undefined && currentPlanEx.recommended_weight !== null) {
            setWeight(currentPlanEx.recommended_weight);
            nextWeightToRec = currentPlanEx.recommended_weight;
          }
        } else if (newWorkingCount < currentPlanEx.target_sets) {
          // Compute dynamic next set advice based on the set just finished!
          const nextAdvice = calculateNextSetAdvice(currentPlanEx, updatedSetsForEx, userProfile);
          if (nextAdvice && nextAdvice.recWeight !== undefined && nextAdvice.recWeight !== null) {
            setWeight(nextAdvice.recWeight);
            setReps(nextAdvice.recReps);
            nextWeightToRec = nextAdvice.recWeight;
            nextRepsToRec = nextAdvice.recReps;
          }
        }

        // Schedule Telegram Bot Audible Push Notification
        scheduleBotRestPush(
          duration,
          currentPlanEx.name,
          Math.min(currentPlanEx.target_sets, newWorkingCount + 1),
          currentPlanEx.target_sets,
          nextWeightToRec,
          nextRepsToRec
        );

        if (newWorkingCount >= currentPlanEx.target_sets) {
          // This exercise is complete! Automatically move to next exercise if available
          if (currentPlanIndex < plannedList.length - 1) {
            setCurrentPlanIndex(prev => prev + 1);
          }
        }

        onRefresh();
      }
    } catch (e) {
      alert('Ошибка при записи подхода');
    } finally {
      setIsSubmitting(false);
    }
  };

  const adjustWeight = (delta) => setWeight((prev) => Math.max(0, Math.round(((parseFloat(prev) || 0) + delta) * 10) / 10));
  const adjustReps = (delta) => setReps((prev) => Math.max(1, (parseInt(prev, 10) || 1) + delta));

  const handleSaveEditedSet = async (updatedFields) => {
    if (!editingSet) return;
    try {
      const res = await fetch(`/api/sets/${editingSet.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedFields)
      });
      if (res.ok) {
        triggerHaptic('success');
        setEditingSet(null);
        if (typeof onRefresh === 'function') onRefresh();
      } else {
        alert('Ошибка при сохранении изменений');
      }
    } catch (e) {
      alert('Ошибка соединения с сервером');
    }
  };

  const handleDeleteEditedSet = async (setId) => {
    if (!confirm('Удалить этот подход?')) return;
    try {
      const res = await fetch(`/api/sets/${setId}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        triggerHaptic('warning');
        setEditingSet(null);
        if (typeof onRefresh === 'function') onRefresh();
      } else {
        alert('Ошибка при удалении подхода');
      }
    } catch (e) {
      alert('Ошибка соединения с сервером');
    }
  };

  // ==========================================
  // 1. ВЫБОР ДНЯ (ЕСЛИ ТРЕНИРОВКА ЕЩЕ НЕ НАЧАТА ИЛИ СВЕРНУТА)
  // ==========================================
  if (!activeWorkout || isMinimized) {
    const recommendedDay = coachDays.find(d => d.is_recommended) || coachDays[0];
    const filteredDays = coachDays.filter(d => {
      if (d.variant !== selectedVariant) return false;
      if (selectedVariant === 'c') {
        return d.periodization_week === selectedPeriodizationWeek;
      }
      return true;
    });
    const displayDays = filteredDays.length > 0 ? filteredDays : coachDays.slice(0, 3);

    return (
      <div className="space-y-4 pt-1">
        {/* Sticky Active Workout Banner when minimized */}
        {activeWorkout && isMinimized && (
          <div 
            onClick={() => { if (typeof onMaximize === 'function') onMaximize(); }}
            className="neu-flat rounded-2xl p-3 flex items-center justify-between bg-emerald-500/10 border-2 border-emerald-500/40 text-emerald-800 dark:text-emerald-300 shadow-md cursor-pointer animate-pulse transition-all active:scale-[0.98]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping shrink-0" />
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Тренировка продолжается</div>
                <div className="text-sm font-black truncate text-slate-800 dark:text-white">{activeWorkout.title || 'Активная тренировка'} · ⏱ {formatTime(workoutDuration)}</div>
              </div>
            </div>
            <button
              onClick={(e) => { e.stopPropagation(); if (typeof onMaximize === 'function') onMaximize(); }}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-black shadow-md hover:bg-emerald-600 transition-all shrink-0 ml-2"
            >
              Развернуть ▶
            </button>
          </div>
        )}

        <div className="space-y-3 pb-1">
          {/* Top Clock Card from screenshot */}
          <NeuHeaderCard 
            theme={theme} 
            onToggleTheme={onToggleTheme} 
            coachDayTitle={recommendedDay ? `План: ${recommendedDay.title.split('—')[0]}` : null}
            userProfile={userProfile}
          />

          {/* Athletic Gamification HUD Card (XP, FitPoints, Level, Tier, Volume, PRs) */}
          <NeuGamificationHUDCard 
            profile={userProfile} 
            onOpenModal={onOpenGamification} 
          />

          {/* 2-Column Athletic Nutrition & Liquid Hydration Grid */}
          <div className="grid grid-cols-2 gap-3 items-stretch">
            {/* Left Column: Calorie & Macro (БЖУ) Hub with Photo Food Analyzer */}
            <AthleticNutritionWidget 
              userProfile={userProfile} 
              onOpenScanner={(tab) => {
                setNutritionModalTab(tab || 'manual');
                setShowNutritionModal(true);
              }} 
              refreshTrigger={nutritionRefreshKey}
            />

            {/* Right Column: Interactive Liquid Shaker (Smooth Water Filling Animation) */}
            <AthleticLiquidWaterWidget 
              userProfile={userProfile} 
            />
          </div>

          {/* Interactive 7-Day Weekly Norm Tracker */}
          <NeuWeeklyNormWidget workouts={workouts} />

          {/* Onlyfits Daily Health Rings (Steps, Sleep, Calories) */}
          <OnlyfitsHealthRingsWidget userProfile={userProfile} />
        </div>

        <div className="text-center py-1">
          <div className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-[#fc4c02]/10 border border-[#fc4c02]/25 mb-1.5 shadow-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-[#fc4c02] animate-ping" />
            <span className="text-[10px] font-black uppercase tracking-wider text-[#fc4c02] font-mono">
              Onlyfits Workout Catalog
            </span>
          </div>
          <h2 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white uppercase font-sans">
            Программы тренировок
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-xs mx-auto">
            Выберите программу Onlyfits под ваши цели и уровень подготовки.
          </p>
        </div>

        {/* Collapsible Dropdown: Program Selection & Filters */}
        {(() => {
          const currentProg = (coachPrograms || ONLYFITS_PROGRAMS_META).find(p => p.id === selectedProgramId) || (coachPrograms || ONLYFITS_PROGRAMS_META)[0];
          const filteredProgs = (coachPrograms || ONLYFITS_PROGRAMS_META).filter(p => {
            if (selectedDifficulty !== 'all' && p.difficulty !== selectedDifficulty) return false;
            if (selectedMuscleFocus !== 'All' && p.focus !== selectedMuscleFocus && !p.focus_label?.toLowerCase().includes(selectedMuscleFocus.toLowerCase())) return false;
            return true;
          });
          const progsToRender = filteredProgs.length > 0 ? filteredProgs : (coachPrograms || ONLYFITS_PROGRAMS_META);

          return (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  try { triggerHaptic('light'); } catch (e) {}
                  setShowCatalogFilters(prev => !prev);
                }}
                className="w-full py-3 px-3.5 rounded-2xl bg-[var(--neu-surface)] border border-[var(--neu-border)] flex items-center justify-between transition-all active:scale-[0.99] cursor-pointer shadow-sm group hover:border-[#22e584]/50"
              >
                <div className="flex items-center space-x-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#22e584]/15 border border-[#22e584]/30 text-[#22e584] flex items-center justify-center text-base font-bold shrink-0">
                    ⚡
                  </span>
                  <div className="text-left min-w-0">
                    <div className="flex items-center space-x-1.5">
                      <span className="text-xs font-black text-slate-800 dark:text-zinc-200 truncate">
                        {currentProg?.title || 'Программа тренировок'}
                      </span>
                      <span className="text-[10px] font-mono font-black text-[#22e584] px-1.5 py-0.2 rounded bg-[#22e584]/10 border border-[#22e584]/30 shrink-0">
                        {currentProg?.days_label}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                      {showCatalogFilters 
                        ? 'Нажмите, чтобы скрыть меню выбора' 
                        : `${currentProg?.subtitle || 'Нажмите, чтобы сменить программу'} · Выбрать ▼`
                      }
                    </div>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0 pl-2">
                  <span className="text-[11px] font-mono font-bold text-[#22e584] hidden xs:inline">
                    {showCatalogFilters ? 'Свернуть' : 'Сменить'}
                  </span>
                  <div className={`w-7 h-7 rounded-full bg-black/10 dark:bg-white/5 flex items-center justify-center text-slate-400 dark:text-zinc-400 text-xs font-mono transition-transform duration-200 ${showCatalogFilters ? 'rotate-180 bg-[#22e584]/15 text-[#22e584]' : ''}`}>
                    ▼
                  </div>
                </div>
              </button>

              {/* Dropdown Content */}
              {showCatalogFilters && (
                <div className="bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-2xl p-3.5 space-y-3.5 shadow-inner animate-in fade-in slide-in-from-top-2 duration-150">
                  {/* 1. Onlyfits Difficulty Filters */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1 text-[11px] font-bold text-slate-500 dark:text-zinc-400">
                      <span>Уровень сложности:</span>
                      {selectedDifficulty !== 'all' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            try { triggerHaptic('light'); } catch (e) {}
                            setSelectedDifficulty('all');
                          }}
                          className="text-[10px] font-bold text-[#22e584] hover:underline cursor-pointer"
                        >
                          Сбросить
                        </button>
                      )}
                    </div>
                    <div className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar pb-1">
                      {[
                        { id: 'all', label: 'Все' },
                        { id: 'beginner', label: '🪺 Beginner' },
                        { id: 'intermediate', label: '🐣 Intermediate' },
                        { id: 'enthusiast', label: '🐥 Enthusiast' },
                        { id: 'advance', label: '🦅 Advance' }
                      ].map(diff => (
                        <button
                          key={diff.id}
                          type="button"
                          onClick={() => {
                            try { triggerHaptic('light'); } catch (e) {}
                            setSelectedDifficulty(diff.id);
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap active:scale-95 cursor-pointer shrink-0 border ${
                            selectedDifficulty === diff.id
                              ? 'bg-[#22e584] text-black border-[#22e584] shadow-md shadow-[#22e584]/30 font-black'
                              : 'bg-black/10 dark:bg-white/5 text-slate-600 dark:text-zinc-400 hover:text-white border-[var(--neu-border)]'
                          }`}
                        >
                          {diff.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 2. Onlyfits Muscle Group Focus Filters */}
                  <div className="space-y-1.5 pt-2 border-t border-[var(--neu-border)]">
                    <div className="flex items-center justify-between px-1 text-[11px] font-bold text-slate-500 dark:text-zinc-400">
                      <span>Мышечный фокус:</span>
                      {selectedMuscleFocus !== 'All' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            try { triggerHaptic('light'); } catch (e) {}
                            setSelectedMuscleFocus('All');
                          }}
                          className="text-[10px] font-bold text-[#22e584] hover:underline cursor-pointer"
                        >
                          Сбросить
                        </button>
                      )}
                    </div>
                    <div className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar pb-1">
                      {[
                        { id: 'All', label: 'Все' },
                        { id: 'Balanced', label: 'Баланс' },
                        { id: 'Glutes', label: 'Ягодицы' },
                        { id: 'Back', label: 'Спина' },
                        { id: 'Delts', label: 'Дельты' },
                        { id: 'Legs', label: 'Ноги' }
                      ].map(foc => (
                        <button
                          key={foc.id}
                          type="button"
                          onClick={() => {
                            try { triggerHaptic('light'); } catch (e) {}
                            setSelectedMuscleFocus(foc.id);
                          }}
                          className={`px-3 py-1 rounded-xl text-xs font-bold transition whitespace-nowrap active:scale-95 cursor-pointer shrink-0 border ${
                            selectedMuscleFocus === foc.id
                              ? 'bg-[#22e584] text-black border-[#22e584] shadow-md shadow-[#22e584]/30 font-black'
                              : 'bg-black/10 dark:bg-white/5 text-slate-600 dark:text-zinc-400 hover:text-white border-[var(--neu-border)]'
                          }`}
                        >
                          {foc.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 3. Program Cards Grid inside Dropdown */}
                  <div className="space-y-2 pt-2 border-t border-[var(--neu-border)]">
                    <div className="flex items-center justify-between px-1 text-[11px] font-bold text-slate-500 dark:text-zinc-400">
                      <span>Выберите программу ({progsToRender.length}):</span>
                      {(selectedDifficulty !== 'all' || selectedMuscleFocus !== 'All') && (
                        <span className="text-[10px] font-mono text-[#22e584]">
                          Фильтр активен
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[380px] overflow-y-auto pr-0.5">
                      {progsToRender.map(prog => {
                        const isSelected = selectedProgramId === prog.id;
                        return (
                          <div
                            key={prog.id}
                            onClick={() => {
                              try { triggerHaptic('light'); } catch (e) {}
                              setSelectedProgramId(prog.id);
                              if (prog.days && prog.days.length > 0) {
                                setSelectedDayKey(prog.days[0].key);
                              }
                              // Automatically collapse dropdown upon selection
                              setShowCatalogFilters(false);
                            }}
                            className={`p-3.5 rounded-2xl border transition-all cursor-pointer relative overflow-hidden flex flex-col justify-between ${
                              isSelected
                                ? 'bg-[#141722] border-[#22e584] ring-2 ring-[#22e584]/40 shadow-xl'
                                : 'bg-black/10 dark:bg-white/5 border-[var(--neu-border)] hover:border-white/20'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-1 mb-1.5">
                                <span className="text-[10px] font-mono font-black text-[#22e584] px-2 py-0.5 rounded-md bg-[#22e584]/15 border border-[#22e584]/30">
                                  {prog.days_label}
                                </span>
                                <span className="text-[10px] font-bold text-zinc-400 px-2 py-0.5 rounded-md bg-white/5">
                                  {prog.difficulty_badge}
                                </span>
                              </div>
                              <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                {prog.title}
                              </h3>
                              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-snug">
                                {prog.subtitle}
                              </p>
                            </div>

                            <div className="mt-3 pt-2 border-t border-white/5 flex items-center justify-between text-[11px]">
                              <span className="text-zinc-400 font-mono">
                                {prog.days?.length || 3} тренировочных дня
                              </span>
                              <span className={`font-bold ${isSelected ? 'text-[#22e584]' : 'text-zinc-500'}`}>
                                {isSelected ? '✓ Выбрано' : 'Выбрать →'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* 4. Days Tabs of Selected Program */}
        {(() => {
          const currentProg = (coachPrograms || ONLYFITS_PROGRAMS_META).find(p => p.id === selectedProgramId) || (coachPrograms || ONLYFITS_PROGRAMS_META)[0];
          const daysList = currentProg?.days || [];

          return (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between px-1 text-xs">
                <span className="font-bold text-slate-700 dark:text-zinc-300">
                  Дни программы {currentProg.title}:
                </span>
                <span className="text-[10px] text-zinc-500 font-mono">
                  {daysList.length} тренировки в сплите
                </span>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                {daysList.map((d, dIdx) => {
                  const isDayActive = selectedDayKey === d.key;
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => {
                        try { triggerHaptic('light'); } catch (e) {}
                        setSelectedDayKey(d.key);
                      }}
                      className={`p-2 rounded-xl text-center transition flex flex-col items-center justify-center active:scale-95 cursor-pointer relative border ${
                        isDayActive
                          ? 'bg-[#22e584] text-black border-[#22e584] shadow-lg shadow-[#22e584]/25 font-black'
                          : 'bg-[var(--neu-surface)] text-slate-600 dark:text-zinc-400 hover:text-white border-[var(--neu-border)]'
                      }`}
                    >
                      <div className="text-[11px] font-black tracking-tight truncate w-full">
                        День {d.day_num || dIdx + 1}
                      </div>
                      <span className={`text-[9px] truncate max-w-full mt-0.5 ${isDayActive ? 'text-black/80 font-bold' : 'text-zinc-500'}`}>
                        {d.title.split(':')[1]?.trim() || d.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* 5. Selected Day Visual Exercise Preview Card */}
        {(() => {
          const activeDay = coachDays.find(d => d.key === selectedDayKey) 
            || coachDays.find(d => d.program_id === selectedProgramId)
            || coachDays.find(d => d.is_recommended)
            || coachDays[0];

          if (!activeDay) return null;

          const isRec = activeDay.is_recommended;
          const cardBorder = isRec 
            ? 'border-[#fc4c02]/40 ring-1 ring-[#fc4c02]/20' 
            : 'border-[var(--neu-border)]';

          return (
            <div className={`bg-[var(--neu-surface)] border ${cardBorder} rounded-3xl p-4 sm:p-5 shadow-2xl relative space-y-3.5`}>
              {/* Day Header with fixed padding to prevent any clipping */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[var(--neu-border-subtle)] pb-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    {isRec && (
                      <span className="bg-[#fc4c02] text-white text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-sm flex items-center space-x-1">
                        <span>🔥</span>
                        <span>Рекомендация тренера</span>
                      </span>
                    )}
                    <span className="text-[10px] font-mono font-black text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 uppercase">
                      {activeDay.program_title || 'Onlyfits'} · {activeDay.difficulty_badge || 'Enthusiast'}
                    </span>
                  </div>

                  <h3 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-white tracking-tight font-sans">
                    {activeDay.title}
                  </h3>

                  {/* Muscle focus chips */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {(activeDay.focus || '').split(',').map((chip, idx) => (
                      <span 
                        key={idx}
                        className="text-[10px] font-black uppercase tracking-wider text-slate-700 dark:text-zinc-300 font-mono bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] px-2 py-0.5 rounded-md"
                      >
                        {chip.trim()}
                      </span>
                    ))}
                  </div>
                </div>

                {/* View Mode Switcher: Visual Cards vs Compact List */}
                <div className="flex items-center self-start sm:self-auto bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] p-1 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setWorkoutViewMode('visual');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer ${
                      workoutViewMode === 'visual'
                        ? 'bg-[#fc4c02] text-white shadow-sm'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title="Показать с фотографиями упражнений"
                  >
                    <span>🖼️</span>
                    <span>Фото</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setWorkoutViewMode('list');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer ${
                      workoutViewMode === 'list'
                        ? 'bg-[#fc4c02] text-white shadow-sm'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title="Показать компактным списком"
                  >
                    <span>📋</span>
                    <span>Список</span>
                  </button>
                </div>
              </div>

              {/* Day Quick Metrics Bar */}
              <div className="grid grid-cols-3 gap-2 bg-[#121316] border border-white/5 rounded-2xl p-2.5 text-center">
                <div>
                  <div className="text-[10px] uppercase font-bold text-zinc-500">Упражнений</div>
                  <div className="text-sm font-black font-mono text-white mt-0.5">
                    {activeDay.exercises?.length || 0}
                  </div>
                </div>
                <div className="border-x border-white/5">
                  <div className="text-[10px] uppercase font-bold text-zinc-500">Подходов</div>
                  <div className="text-sm font-black font-mono text-[#fc4c02] mt-0.5">
                    {(activeDay.exercises || []).reduce((acc, e) => acc + (e.target_sets || 3), 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-bold text-zinc-500">Время</div>
                  <div className="text-sm font-black font-mono text-white mt-0.5">
                    ~45-50 м
                  </div>
                </div>
              </div>

              {/* EXERCISES: VISUAL CARDS GRID */}
              {workoutViewMode === 'visual' ? (
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                  {(activeDay.exercises || []).map((ex, i) => {
                    const cleanName = ex.name.split('(')[0].trim();
                    const isOverload = ex.progression_status === 'INCREASE';
                    const hasElbowWarmup = (ex.warmup_pyramid || []).some(w => w.code && w.code.startsWith('P')) || 
                                           ex.name.toLowerCase().includes('нейтральн') || 
                                           ex.name.toLowerCase().includes('хаммер');
                    const rawGif = ex.image_url || exerciseGuides[ex.name]?.local_video || exerciseGuides[ex.name]?.remote_video || '/static/videos/barbell_bench_press.gif';
                    const gifUrl = rawGif && rawGif.startsWith('/static/videos/') && !rawGif.includes('?v=') ? `${rawGif}?v=76` : rawGif;

                    return (
                      <div
                        key={i}
                        onClick={() => {
                          triggerHaptic('light');
                          setPreviewGuideEx(ex);
                        }}
                        className="bg-[#121316] border border-white/10 hover:border-[#fc4c02]/60 rounded-2xl overflow-hidden shadow-md transition-all active:scale-[0.98] cursor-pointer flex flex-col justify-between group relative"
                      >
                        {/* Motion GIF Image Box */}
                        <div className="relative w-full aspect-[4/3] bg-black overflow-hidden">
                          <img
                            src={gifUrl}
                            alt={cleanName}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            onError={(e) => {
                              e.target.onerror = null;
                              e.target.src = '/static/videos/barbell_bench_press.gif';
                            }}
                          />
                          {/* Gradient Shading */}
                          <div className="absolute inset-0 bg-gradient-to-t from-[#121316] via-transparent to-black/40 pointer-events-none" />

                          {/* Index Pill */}
                          <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-lg bg-black/70 backdrop-blur-md border border-white/15 text-[10px] font-mono font-black text-white flex items-center space-x-0.5">
                            <span className="text-[#fc4c02]">#</span>
                            <span>{String(i + 1).padStart(2, '0')}</span>
                          </div>

                          {/* Top Right Badge: Elbow Pre-activation or Overload */}
                          {hasElbowWarmup ? (
                            <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded-lg bg-amber-500 text-gym-950 font-black text-[9px] uppercase tracking-wider flex items-center space-x-0.5 shadow-md">
                              <span>⚡</span>
                              <span>Преактивация</span>
                            </div>
                          ) : isOverload ? (
                            <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded-lg bg-emerald-500 text-gym-950 font-black text-[9px] uppercase tracking-wider flex items-center space-x-0.5 shadow-md">
                              <span>▲</span>
                              <span>Прогрессия</span>
                            </div>
                          ) : null}

                          {/* Bottom Overlay on Image */}
                          <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between pointer-events-none">
                            <span className="text-[10px] font-mono font-bold text-zinc-300 bg-black/70 px-1.5 py-0.5 rounded backdrop-blur-sm border border-white/10">
                              {ex.target_sets}×{ex.target_reps}
                            </span>
                            <span className="text-[11px] font-mono font-black text-white px-2 py-0.5 rounded-md bg-[#fc4c02] shadow-sm">
                              {ex.recommended_weight} кг
                            </span>
                          </div>
                        </div>

                        {/* Title & Info */}
                        <div className="p-2.5 pt-2 flex flex-col justify-between flex-1">
                          <div>
                            <h4 className="text-xs font-black text-white leading-snug line-clamp-2 min-h-[32px] group-hover:text-[#fc4c02] transition-colors" title={ex.name}>
                              {cleanName}
                            </h4>
                            {ex.primary_muscle && (
                              <div className="text-[10px] text-zinc-400 truncate mt-1">
                                {ex.primary_muscle.split('(')[0].trim()}
                              </div>
                            )}
                          </div>

                          <div className="mt-2 pt-1.5 border-t border-white/5 flex items-center justify-between text-[10px] text-zinc-400 font-medium">
                            <span className="text-[#fc4c02] group-hover:underline flex items-center space-x-0.5 font-bold">
                              <span>Техника</span>
                              <span>→</span>
                            </span>
                            {ex.pr_weight > 0 ? (
                              <span className="text-amber-400 font-mono text-[9px] font-bold">
                                PR {ex.pr_weight} кг
                              </span>
                            ) : (
                              <span className="text-zinc-500 font-mono text-[9px]">
                                {ex.estimated_1rm > 0 ? `1ПМ ~${ex.estimated_1rm}` : 'Старт'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* COMPACT LIST VIEW */
                <div className="bg-[#121316] border border-white/5 rounded-2xl p-2.5 space-y-1 divide-y divide-white/[0.04]">
                  {(activeDay.exercises || []).map((ex, i) => {
                    const cleanName = ex.name.split('(')[0].trim();
                    const isOverload = ex.progression_status === 'INCREASE';
                    const hasElbowWarmup = (ex.warmup_pyramid || []).some(w => w.code && w.code.startsWith('P')) || 
                                           ex.name.toLowerCase().includes('нейтральн') || 
                                           ex.name.toLowerCase().includes('хаммер');
                    const rawGif = ex.image_url || exerciseGuides[ex.name]?.local_video || exerciseGuides[ex.name]?.remote_video || '/static/videos/barbell_bench_press.gif';
                    const gifUrl = rawGif && rawGif.startsWith('/static/videos/') && !rawGif.includes('?v=') ? `${rawGif}?v=76` : rawGif;

                    return (
                      <div 
                        key={i} 
                        onClick={() => {
                          triggerHaptic('light');
                          setPreviewGuideEx(ex);
                        }}
                        className="flex items-center justify-between py-2 first:pt-1 last:pb-1 hover:bg-white/[0.02] rounded-xl px-1.5 transition cursor-pointer"
                      >
                        {/* Left: Thumbnail + Name */}
                        <div className="flex items-center space-x-2.5 min-w-0 pr-2 flex-1">
                          <div className="w-11 h-11 rounded-xl bg-black border border-white/10 overflow-hidden shrink-0 relative">
                            <img 
                              src={gifUrl} 
                              alt={cleanName} 
                              loading="lazy" 
                              className="w-full h-full object-cover" 
                              onError={(e) => { e.target.onerror = null; e.target.src = '/static/videos/barbell_bench_press.gif'; }}
                            />
                            <span className="absolute bottom-0 right-0 bg-black/80 text-[8px] font-mono text-zinc-300 px-1 rounded-tl">
                              #{i + 1}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-bold text-white leading-snug truncate" title={cleanName}>
                              {cleanName}
                            </div>
                            <div className="flex items-center space-x-1.5 mt-0.5">
                              {hasElbowWarmup && (
                                <span className="text-[9px] font-black font-mono text-amber-300 px-1 py-0.2 bg-amber-500/15 border border-amber-500/30 rounded flex items-center space-x-0.5">
                                  <span>⚡</span>
                                  <span>Преактивация</span>
                                </span>
                              )}
                              {isOverload ? (
                                <span className="text-[9px] font-black font-mono text-emerald-400 px-1 py-0.2 bg-emerald-500/15 border border-emerald-500/30 rounded">
                                  ↗ {ex.progression_badge || '+2.5 кг'}
                                </span>
                              ) : (
                                <span className="text-[9px] text-zinc-400 font-medium">
                                  {ex.primary_muscle ? ex.primary_muscle.split('(')[0].trim() : 'Базовое'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right: Sets & Weight */}
                        <div className="flex items-center space-x-1.5 shrink-0 font-mono text-right">
                          <span className="text-[11px] text-zinc-400 font-medium">
                            {ex.target_sets}×{ex.target_reps}
                          </span>
                          <span className="text-[11px] font-black text-white px-2 py-0.5 rounded-lg bg-zinc-800/90 border border-white/10 shadow-sm">
                            {ex.recommended_weight} кг
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Primary Start Workout Action (Onlyfits Neon Gradient CTA) */}
              <button
                onClick={() => handleStartDay(activeDay.type, activeDay.variant, activeDay.periodization_week || 1, activeDay.key, activeDay.program_id)}
                className="w-full py-4 rounded-2xl font-black text-xs sm:text-sm uppercase tracking-wider transition flex items-center justify-center space-x-2 shadow-xl shadow-[#22e584]/30 bg-gradient-to-r from-[#22e584] to-[#10b981] hover:brightness-110 text-black active:scale-98 cursor-pointer"
              >
                <Icons.Play className="w-4 h-4 fill-black text-black" />
                <span className="text-black font-black">
                  НАЧАТЬ ТРЕНИРОВКУ {activeDay.title?.toUpperCase()}
                </span>
              </button>
            </div>
          );
        })()}

        {/* 6. Optional Classic Wave Periodization Drawer */}
        <div className="bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-2xl p-2.5">
          <button
            type="button"
            onClick={() => setShowPplPeriodization(prev => !prev)}
            className="w-full flex items-center justify-between text-xs font-bold text-slate-700 dark:text-zinc-300 cursor-pointer"
          >
            <span className="flex items-center space-x-1.5">
              <span>📈</span>
              <span>Классическая волновая периодизация (PPL 3-недельный цикл)</span>
            </span>
            <span className="text-[11px] text-zinc-400 font-mono">
              {showPplPeriodization ? 'Свернуть ▲' : 'Развернуть ▼'}
            </span>
          </button>

          {showPplPeriodization && (
            <div className="mt-3 pt-3 border-t border-[var(--neu-border-subtle)] space-y-2 animate-in fade-in">
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { week: 1, label: 'Нед. 1', title: 'Лёгкая', icon: '🟢', reps: '12–15 повт.', rir: 'RIR 3–4' },
                  { week: 2, label: 'Нед. 2', title: 'Средняя', icon: '🟡', reps: '8–10 повт.', rir: 'RIR 2' },
                  { week: 3, label: 'Нед. 3', title: 'Тяжёлая', icon: '🔴', reps: '5–6 повт.', rir: 'RIR 0–1' }
                ].map((w) => {
                  const isWeekActive = selectedPeriodizationWeek === w.week;
                  return (
                    <button
                      key={w.week}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        handleSelectWeek(w.week);
                      }}
                      className={`py-2 px-1.5 rounded-xl text-center transition flex flex-col items-center justify-center active:scale-95 cursor-pointer relative ${
                        isWeekActive
                          ? 'bg-[#fc4c02]/15 border-2 border-[#fc4c02] shadow-md shadow-[#fc4c02]/20'
                          : 'bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)]'
                      }`}
                    >
                      <div className="flex items-center space-x-1 text-xs font-black">
                        <span>{w.icon}</span>
                        <span className={isWeekActive ? 'text-white font-black' : 'text-zinc-400 font-bold'}>
                          {w.label}
                        </span>
                      </div>
                      <span className={`text-[10px] font-black mt-0.5 ${isWeekActive ? 'text-[#fc4c02]' : 'text-zinc-400'}`}>
                        {w.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        {/* Food Photo Analysis & KBJU Nutrition Modal */}
        <FoodPhotoAnalysisModal
          isOpen={showNutritionModal}
          onClose={() => setShowNutritionModal(false)}
          userProfile={userProfile}
          initialTab={nutritionModalTab}
          onMealLogged={() => setNutritionRefreshKey(k => k + 1)}
        />

        {/* Exercise Technique Preview Modal (from Program Selection Cards) */}
        <ExerciseVideoModal
          isOpen={!!previewGuideEx}
          onClose={() => setPreviewGuideEx(null)}
          exerciseName={previewGuideEx?.name}
          warmupPyramid={previewGuideEx?.warmup_pyramid}
          guide={exerciseGuides[previewGuideEx?.name] || (previewGuideEx ? {
            name: previewGuideEx.name,
            local_video: previewGuideEx.image_url,
            primary_muscle: previewGuideEx.primary_muscle,
            tip: previewGuideEx.tip,
            warmup_pyramid: previewGuideEx.warmup_pyramid
          } : null)}
        />
      </div>
    );
  }

  // ==========================================
  // 2. ИДЕТ АВТОМАТИЧЕСКАЯ ТРЕНИРОВКА (GUIDED STEPPER)
  // ==========================================
  const allCurrentSets = setsByExercise[currentPlanEx?.name] || [];
  const workingSetsDone = allCurrentSets.filter(s => (s.set_type || 'normal') !== 'warmup').length;
  const currentSetNum = workingSetsDone + 1;
  const totalTargetSets = currentPlanEx?.target_sets || 3;
  const isCurrentExCompleted = workingSetsDone >= totalTargetSets;

  // Calculate overall workout completion percentage based on working sets
  const totalPlannedSetsAll = plannedList.reduce((sum, p) => sum + p.target_sets, 0);
  const totalLoggedWorkingSetsAll = activeWorkout.sets.filter(s => (s.set_type || 'normal') !== 'warmup').length;
  const overallProgressPct = totalPlannedSetsAll > 0 ? Math.min(100, Math.round((totalLoggedWorkingSetsAll / totalPlannedSetsAll) * 100)) : 0;
  const isFullWorkoutComplete = plannedList.every(p => {
    const ws = (setsByExercise[p.name] || []).filter(s => (s.set_type || 'normal') !== 'warmup');
    return ws.length >= p.target_sets;
  });

  return (
    <div className="space-y-3 pb-2 select-none">
      {/* 1. Responsive 2-Tier Workout Header (Strava Athletic Style) */}
      <div className="bg-[#18191d] border border-white/10 rounded-2xl p-3 shadow-xl space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#fc4c02] live-dot shrink-0"></span>
            <h2 className="text-sm font-black text-white tracking-tight truncate">
              {activeWorkout.title}
            </h2>
          </div>
          <span className="text-xs font-mono font-black text-[#fc4c02] bg-[#121316] border border-white/10 px-2.5 py-1 rounded-xl shrink-0">
            ⏱ {formatTime(workoutDuration)}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
          {onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              title="Свернуть тренировку в фоновый режим"
              className="w-full text-center text-xs font-bold text-zinc-300 hover:text-white bg-white/5 hover:bg-white/10 py-2 px-1 rounded-xl border border-white/10 active:scale-95 transition flex items-center justify-center space-x-1"
            >
              <span>▾</span>
              <span>Свернуть</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDiscardWorkout}
            title="Отменить и сбросить эту тренировку"
            className="w-full text-center text-xs font-bold text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 py-2 px-1 rounded-xl border border-rose-500/30 active:scale-95 transition flex items-center justify-center space-x-1"
          >
            <span>🗑</span>
            <span>Сбросить</span>
          </button>

          <button
            type="button"
            onClick={handleFinishWorkout}
            title="Завершить тренировку и сохранить в историю"
            className="w-full text-center text-xs font-black text-black bg-gradient-to-r from-[#22e584] to-[#10b981] hover:brightness-110 py-2 px-1 rounded-xl shadow-md shadow-[#22e584]/25 active:scale-95 transition flex items-center justify-center space-x-1"
          >
            <span>✓</span>
            <span>Завершить</span>
          </button>
        </div>
      </div>

      {/* 2. Story-style Segmented Progress Bar */}
      <div className="space-y-1 px-0.5">
        <div className="flex space-x-1">
          {plannedList.map((p, idx) => {
            const ws = (setsByExercise[p.name] || []).filter(s => (s.set_type || 'normal') !== 'warmup');
            const complete = ws.length >= p.target_sets;
            const isCurrent = idx === currentPlanIndex;
            return (
              <button
                key={p.name}
                onClick={() => setCurrentPlanIndex(idx)}
                className={`flex-1 h-1.5 rounded-full transition-all duration-300 ${
                  complete
                    ? 'bg-[#fc4c02]'
                    : isCurrent
                    ? 'bg-white ring-2 ring-white/30'
                    : 'bg-white/10'
                }`}
                title={`${idx + 1}. ${p.name}`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] text-zinc-400 font-mono">
          <span>Упр {currentPlanIndex + 1} из {plannedList.length}</span>
          <span className="text-[#fc4c02] font-black">
            {isCurrentExCompleted ? '✓ Упражнение выполнено' : (
              setType === 'warmup' ? '🔥 Разминочный сет (W)' : `Подход ${currentSetNum} из ${totalTargetSets}`
            )}
          </span>
        </div>
      </div>

      {/* 3. Rest Timer (Strava Athletic Style) */}
      {restActive && (
        <div className="bg-[#18191d] border border-[#fc4c02]/40 rounded-3xl p-4 shadow-2xl animate-in fade-in space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 rounded-2xl bg-[#fc4c02] text-white flex flex-col items-center justify-center font-mono font-black shadow-lg shadow-[#fc4c02]/30">
                <span className="text-sm leading-none">{formatTime(restSecondsLeft)}</span>
                <span className="text-[8px] opacity-80 font-sans uppercase font-bold mt-0.5">отдых</span>
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center space-x-1.5 flex-wrap">
                  <span className="text-xs font-black text-white">Таймер отдыха</span>
                  {restBadge && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#fc4c02]/20 text-[#fc4c02] border border-[#fc4c02]/30">
                      {restBadge}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-zinc-300 font-medium leading-tight">
                  {restReason || 'Дышите глубоко и восстанавливайте силы'}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-1.5">
              <button
                type="button"
                onClick={() => {
                  const next = !botPushEnabled;
                  setBotPushEnabled(next);
                  try { localStorage.setItem('gym_tracker_bot_push_enabled', String(next)); } catch (e) {}
                  triggerHaptic('light');
                  if (next) {
                    scheduleBotRestPush(restSecondsLeft, currentPlanEx?.name, currentWorkingCount + 1, currentPlanEx?.target_sets, weight, reps);
                  } else {
                    cancelBotRestPush();
                  }
                }}
                title={botPushEnabled ? 'Звуковой пуш Telegram включен' : 'Звуковой пуш Telegram выключен'}
                className={`px-2 py-1 rounded-xl flex items-center space-x-1 text-[10px] font-bold transition border ${
                  botPushEnabled 
                    ? 'bg-[#fc4c02]/15 border-[#fc4c02]/40 text-[#fc4c02] shadow-sm' 
                    : 'bg-white/5 border-white/10 text-zinc-500'
                }`}
              >
                <span>{botPushEnabled ? '📲 Звук в TG' : '🔕 Без TG'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playChimeSound();
                }}
                title={soundEnabled ? 'Звук в приложении включен' : 'Звук выключен'}
                className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition border ${
                  soundEnabled 
                    ? 'bg-[#fc4c02]/15 border-[#fc4c02]/40 text-[#fc4c02]' 
                    : 'bg-white/5 border-white/10 text-zinc-500'
                }`}
              >
                {soundEnabled ? '🔔' : '🔕'}
              </button>

              <button
                onClick={cancelRestTimer}
                className="text-[11px] font-bold bg-white/5 hover:bg-white/10 text-zinc-300 px-2.5 py-1.5 rounded-xl border border-white/10 active:scale-95 transition"
              >
                Пропустить
              </button>
            </div>
          </div>

          {/* Visual Progress Bar */}
          <div className="w-full bg-black/40 h-1.5 rounded-full overflow-hidden border border-white/5">
            <div 
              className="bg-[#fc4c02] h-full transition-all duration-500 ease-linear rounded-full shadow-[0_0_8px_rgba(252,76,2,0.8)]"
              style={{
                width: `${Math.min(100, Math.max(0, restPreset > 0 ? (restSecondsLeft / restPreset) * 100 : 0))}%`
              }}
            />
          </div>

          {/* Quick presets & Time adjustments */}
          <div className="flex items-center justify-between gap-1 pt-1 border-t border-white/5 text-[11px]">
            <div className="flex items-center space-x-1 overflow-x-auto no-scrollbar py-0.5 max-w-[65%]">
              {[45, 60, 90, 120, 150, 180].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setFixedRestTime(s)}
                  className={`px-1.5 py-0.5 rounded-lg font-mono text-[10px] font-bold border shrink-0 transition ${
                    Math.abs(restSecondsLeft - s) < 3
                      ? 'bg-[#fc4c02] text-white border-[#fc4c02] font-black shadow-sm shadow-[#fc4c02]/30'
                      : 'bg-[#121316] text-zinc-400 border-white/10 hover:text-white'
                  }`}
                >
                  {s >= 60 ? `${s / 60}м` : `${s}с`}
                </button>
              ))}
            </div>

            <div className="flex items-center space-x-1 shrink-0">
              <button
                type="button"
                onClick={() => adjustRestTime(-15)}
                className="bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10 px-2 py-0.5 rounded-lg font-mono text-[10px] font-bold active:scale-95 transition"
              >
                -15с
              </button>
              <button
                type="button"
                onClick={() => adjustRestTime(30)}
                className="bg-[#fc4c02]/20 hover:bg-[#fc4c02]/30 text-[#fc4c02] border border-[#fc4c02]/30 px-2 py-0.5 rounded-lg font-mono text-[10px] font-black active:scale-95 transition"
              >
                +30с
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. CURRENT EXERCISE CARD (Strava Athletic Style) */}
      {currentPlanEx && (
        <div className="bg-[#18191d] border border-white/10 rounded-3xl p-4 shadow-xl space-y-3.5">
          {/* Header: Title + Actions */}
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <h3 className="text-lg font-black text-white leading-snug">
                {currentPlanEx.name}
              </h3>
              <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                <span className="text-xs font-mono font-bold text-[#fc4c02]">
                  🎯 {currentPlanEx.recommended_weight} кг · {currentPlanEx.target_sets}×{currentPlanEx.target_reps}
                </span>
                {currentPlanEx.progression_badge && (
                  <span className={`text-[10px] font-black px-1.5 py-0.2 rounded uppercase ${
                    currentPlanEx.progression_status === 'INCREASE'
                      ? 'bg-[#fc4c02]/20 text-[#fc4c02] border border-[#fc4c02]/40'
                      : currentPlanEx.progression_status === 'MAINTAIN'
                      ? 'bg-sky-500/20 text-sky-400 border border-sky-500/30'
                      : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                  }`}>
                    {currentPlanEx.progression_badge}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center space-x-1.5 shrink-0 pt-0.5">
              <button
                type="button"
                onClick={() => setShowWarmupModal(true)}
                title="Разминочная лестница (пирамида подходов)"
                className="text-xs text-amber-300 hover:text-white bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1.5 rounded-xl border border-amber-500/40 flex items-center space-x-1 font-bold active:scale-95 transition shadow-sm"
              >
                <span>🪜 Разминка</span>
              </button>

              <button
                type="button"
                onClick={() => setShowVideoModal(true)}
                className="text-xs text-white hover:text-white bg-white/5 hover:bg-white/10 px-2.5 py-1.5 rounded-xl border border-white/10 flex items-center space-x-1 font-bold active:scale-95 transition shadow-sm"
              >
                <svg className="w-3.5 h-3.5 text-[#fc4c02]" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M8 5v14l11-7z"/>
                </svg>
                <span>Техника</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSwapModal(true)}
                title="Заменить упражнение"
                className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white flex items-center justify-center border border-white/10 active:scale-95 transition text-xs"
              >
                🔄
              </button>
            </div>
          </div>

          {/* Coach Tip Toggle (Collapsible to keep UI airy) */}
          {(currentPlanEx.recommendation_note || currentPlanEx.last_sets_summary?.length > 0 || currentPlanEx.tip) && (
            <div>
              <button
                onClick={() => setShowCoachTip(prev => !prev)}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 flex items-center space-x-1 transition active:scale-95"
              >
                <span>💡 Подсказка и прошлая тренировка</span>
                <span className="text-[9px]">{showCoachTip ? '▲' : '▼'}</span>
              </button>

              {showCoachTip && (
                <div className="mt-2 bg-[#121316] border border-white/5 rounded-2xl p-3 text-xs space-y-1.5 animate-in fade-in">
                  {currentPlanEx.recommendation_note && (
                    <p className="text-[#fc4c02] font-semibold leading-relaxed">
                      {currentPlanEx.recommendation_note}
                    </p>
                  )}
                  {currentPlanEx.last_sets_summary?.length > 0 && (
                    <p className="text-zinc-400 text-[11px]">
                      Прошлая тренировка: <strong className="text-white font-mono">{currentPlanEx.last_sets_summary.join(', ')}</strong>
                    </p>
                  )}
                  {currentPlanEx.tip && (
                    <p className="text-zinc-400 text-[11px] italic">
                      💡 {currentPlanEx.tip}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* IF COMPLETED */}
          {isCurrentExCompleted ? (
            <div className="bg-[#fc4c02]/10 border border-[#fc4c02]/30 rounded-2xl p-4 text-center space-y-2.5">
              <p className="text-[#fc4c02] font-black text-sm">✓ Все {totalTargetSets} подхода выполнены!</p>
              {currentPlanIndex < plannedList.length - 1 ? (
                <button
                  onClick={() => setCurrentPlanIndex(prev => prev + 1)}
                  className="w-full py-3.5 bg-[#fc4c02] hover:bg-[#e04402] text-white font-black text-sm rounded-xl shadow-lg shadow-[#fc4c02]/25 flex items-center justify-center space-x-1 active:scale-95 transition"
                >
                  <span>СЛЕДУЮЩЕЕ УПРАЖНЕНИЕ</span>
                  <Icons.Next />
                </button>
              ) : (
                <button
                  onClick={handleFinishWorkout}
                  className="w-full py-3.5 bg-[#fc4c02] hover:bg-[#e04402] text-white font-black text-sm rounded-xl shadow-lg shadow-[#fc4c02]/25 active:scale-95 transition"
                >
                  🎉 ВСЯ ПРОГРАММА ВЫПОЛНЕНА! ЗАВЕРШИТЬ
                </button>
              )}
            </div>
          ) : (
            <>
              {/* ONLYFITS COLLAPSIBLE WARM-UP SETS BLOCK */}
              <div className="bg-[#121316] border border-white/5 rounded-2xl p-3 space-y-2">
                <div 
                  onClick={() => setWarmupCollapsed(prev => !prev)}
                  className="flex items-center justify-between cursor-pointer select-none"
                >
                  <div className="flex items-center space-x-2">
                    <span className="text-amber-400 text-xs">ⓘ</span>
                    <span className="text-xs font-black uppercase text-amber-300 font-sans tracking-wide">
                      Warm-up sets
                    </span>
                    <span className="text-[10px] text-zinc-500 font-mono">
                      ({(currentPlanEx.warmup_pyramid || []).length} разминки)
                    </span>
                  </div>
                  <button className="text-zinc-400 hover:text-white text-xs font-mono">
                    {warmupCollapsed ? 'Развернуть ▼' : 'Свернуть ▲'}
                  </button>
                </div>

                {!warmupCollapsed && (
                  <div className="space-y-1.5 pt-1">
                    {(currentPlanEx.warmup_pyramid && currentPlanEx.warmup_pyramid.length > 0 ? currentPlanEx.warmup_pyramid : [
                      { code: "W1", weight: Math.max(10, Math.round((parseFloat(currentPlanEx.recommended_weight || 20) * 0.4) / 2.5) * 2.5), reps: 10, stage: "Суставная разминка" },
                      { code: "W2", weight: Math.max(15, Math.round((parseFloat(currentPlanEx.recommended_weight || 20) * 0.6) / 2.5) * 2.5), reps: 5, stage: "Нейромышечная активация" }
                    ]).map((w, wIdx) => {
                      const warmupSetsLogged = currentSets.filter(s => (s.set_type || 'normal') === 'warmup');
                      const isDone = warmupSetsLogged.length > wIdx;
                      return (
                        <div 
                          key={wIdx}
                          className={`flex items-center justify-between p-2 rounded-xl border transition ${
                            isDone 
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' 
                              : 'bg-[#18191d] border-white/5 text-zinc-300'
                          }`}
                        >
                          <div className="flex items-center space-x-2 min-w-0">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-black ${
                              isDone ? 'bg-emerald-500 text-white' : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            }`}>
                              {w.code || `W${wIdx + 1}`}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-mono font-bold text-white">
                                {w.weight} кг × {w.reps} повт.
                              </div>
                              <div className="text-[9px] text-zinc-400 truncate">
                                {w.stage}
                              </div>
                            </div>
                          </div>

                          {isDone ? (
                            <span className="w-8 h-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center font-bold text-xs shadow-sm">
                              ✓
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleLogWarmupSet(w.weight, w.reps)}
                              className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold active:scale-95 transition flex items-center space-x-1 cursor-pointer shadow-sm"
                              title="Записать этот разминочный подход"
                            >
                              <span>✓ Записать</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Dynamic Next Set Advice Card */}
              {nextSetAdvice && setType !== 'warmup' && (
                <div className="bg-[#121316] border border-white/10 rounded-2xl p-3 shadow-md space-y-1.5 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5">
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg border uppercase tracking-wider ${nextSetAdvice.badgeColor}`}>
                        {nextSetAdvice.badge}
                      </span>
                      <span className="text-[10px] text-zinc-400 font-mono">
                        Подход {Math.min(currentPlanEx.target_sets, currentWorkingCount + 1)} из {currentPlanEx.target_sets}
                      </span>
                    </div>
                    {nextSetAdvice.canApply && weight !== nextSetAdvice.recWeight && (
                      <button
                        type="button"
                        onClick={() => {
                          setWeight(nextSetAdvice.recWeight);
                          setReps(nextSetAdvice.recReps);
                          triggerHaptic('medium');
                        }}
                        className="text-[10px] font-black bg-[#fc4c02]/20 hover:bg-[#fc4c02]/30 text-[#fc4c02] border border-[#fc4c02]/40 px-2.5 py-1 rounded-xl transition active:scale-95 flex items-center space-x-1 shadow-sm"
                      >
                        <span>Применить {nextSetAdvice.recWeight} кг</span>
                        <span>✓</span>
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-zinc-200 leading-relaxed font-medium">
                    {nextSetAdvice.message}
                  </p>
                </div>
              )}

              {/* ONLYFITS WORKING SETS TABLE */}
              <div className="bg-[#121316] border border-white/5 rounded-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase text-white font-sans tracking-wide flex items-center space-x-1.5">
                    <span>📊</span>
                    <span>Рабочие подходы</span>
                  </span>
                  <span className="text-[11px] font-mono text-zinc-400">
                    Выполнено: <strong className="text-emerald-400">{currentWorkingCount}</strong> из {currentPlanEx.target_sets || 3}
                  </span>
                </div>

                {/* Table Header */}
                <div className="grid grid-cols-12 gap-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-1 font-mono">
                  <div className="col-span-2 text-center">Сет</div>
                  <div className="col-span-3 text-center">Цель</div>
                  <div className="col-span-3 text-center">Вес (кг)</div>
                  <div className="col-span-2 text-center">Повт.</div>
                  <div className="col-span-2 text-center">Статус</div>
                </div>

                {/* Table Rows */}
                <div className="space-y-1.5">
                  {Array.from({ length: Math.max(currentPlanEx.target_sets || 3, currentWorkingCount + (isCurrentExCompleted ? 0 : 1)) }).map((_, idx) => {
                    const setNum = idx + 1;
                    const isCompleted = idx < currentWorkingCount;
                    const completedSet = isCompleted ? currentWorkingSets[idx] : null;
                    const isActive = idx === currentWorkingCount && !isCurrentExCompleted;

                    return (
                      <div 
                        key={setNum}
                        className={`grid grid-cols-12 gap-1 items-center p-2 rounded-xl border transition ${
                          isCompleted 
                            ? 'bg-emerald-500/10 border-emerald-500/30' 
                            : isActive 
                            ? 'bg-[#18191d] border-[#fc4c02]/50 ring-1 ring-[#fc4c02]/30 shadow-md' 
                            : 'bg-[#18191d]/40 border-white/5 opacity-50'
                        }`}
                      >
                        {/* 1. Set Number Badge */}
                        <div className="col-span-2 flex justify-center">
                          <span className={`w-6 h-6 rounded-full flex items-center justify-center font-black text-xs font-mono shadow-sm ${
                            isCompleted 
                              ? 'bg-emerald-500 text-white' 
                              : isActive 
                              ? 'bg-[#fc4c02] text-white animate-pulse' 
                              : 'bg-zinc-800 text-zinc-400'
                          }`}>
                            {setNum}
                          </span>
                        </div>

                        {/* 2. Target / Prev */}
                        <div className="col-span-3 text-center text-xs font-mono text-zinc-400">
                          {currentPlanEx.recommended_weight} кг
                        </div>

                        {/* 3. Weight */}
                        <div className="col-span-3 text-center">
                          {isCompleted ? (
                            <span className="text-xs font-black font-mono text-white">{completedSet.weight}</span>
                          ) : isActive ? (
                            <div className="flex items-center justify-center space-x-1">
                              <button 
                                type="button" 
                                onClick={() => adjustWeight(-2.5)} 
                                className="w-5 h-5 rounded bg-white/5 text-zinc-300 text-[10px] font-bold hover:bg-white/10"
                              >
                                -
                              </button>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={weight}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => setWeight(cleanNumericInput(e.target.value, true))}
                                className="w-10 text-center bg-black/40 border border-white/10 rounded px-0.5 py-0.5 text-xs font-mono font-black text-white focus:outline-none"
                              />
                              <button 
                                type="button" 
                                onClick={() => adjustWeight(+2.5)} 
                                className="w-5 h-5 rounded bg-[#fc4c02]/20 text-[#fc4c02] text-[10px] font-bold hover:bg-[#fc4c02]/30"
                              >
                                +
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs font-mono text-zinc-500">—</span>
                          )}
                        </div>

                        {/* 4. Reps */}
                        <div className="col-span-2 text-center">
                          {isCompleted ? (
                            <span className="text-xs font-black font-mono text-white">{completedSet.reps}</span>
                          ) : isActive ? (
                            <div className="flex items-center justify-center space-x-0.5">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={reps}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => setReps(cleanNumericInput(e.target.value, false))}
                                className="w-8 text-center bg-black/40 border border-white/10 rounded px-0.5 py-0.5 text-xs font-mono font-black text-white focus:outline-none"
                              />
                            </div>
                          ) : (
                            <span className="text-xs font-mono text-zinc-500">—</span>
                          )}
                        </div>

                        {/* 5. Complete Button / Checkmark */}
                        <div className="col-span-2 flex justify-center">
                          {isCompleted ? (
                            <button
                              type="button"
                              onClick={() => { triggerHaptic('light'); setEditingSet(completedSet); }}
                              className="w-7 h-7 rounded-xl bg-emerald-500 text-white flex items-center justify-center text-xs font-black shadow cursor-pointer active:scale-90 transition"
                              title="Нажмите для редактирования"
                            >
                              ✓
                            </button>
                          ) : isActive ? (
                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => { triggerHaptic('success'); handleAddSet(); }}
                              className="w-8 h-8 rounded-xl bg-[#fc4c02] hover:bg-[#e04402] text-white flex items-center justify-center text-sm font-black shadow-lg shadow-[#fc4c02]/30 cursor-pointer active:scale-90 transition"
                              title="Завершить подход"
                            >
                              ✓
                            </button>
                          ) : (
                            <span className="w-7 h-7 rounded-xl border border-white/10 text-zinc-600 flex items-center justify-center text-xs">
                              ○
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Action Row: Add Set & Quick Rest Timer Button */}
                <div className="flex items-center justify-between pt-1 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      currentPlanEx.target_sets = (currentPlanEx.target_sets || 3) + 1;
                      onRefresh();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-zinc-300 hover:text-white active:scale-95 transition flex items-center space-x-1 cursor-pointer"
                  >
                    <span>+ Подход</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      const duration = 90;
                      const targetEndTime = Date.now() + duration * 1000;
                      try {
                        localStorage.setItem('gym_tracker_rest_end', String(targetEndTime));
                        localStorage.setItem('gym_tracker_rest_total', String(duration));
                      } catch (e) {}
                      setRestPreset(duration);
                      setRestSecondsLeft(duration);
                      setRestReason('Отдых между подходами');
                      setRestBadge('90 сек');
                      setRestActive(true);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#fc4c02]/15 hover:bg-[#fc4c02]/25 border border-[#fc4c02]/30 text-xs font-bold text-[#fc4c02] active:scale-95 transition flex items-center space-x-1 cursor-pointer font-mono"
                  >
                    <span>⏱ 1 мин 30 сек</span>
                  </button>
                </div>
              </div>
            </>
          )}
{/* Completed Sets Summary for CURRENT Exercise */}
          {(setsByExercise[currentPlanEx.name] || []).length > 0 && (
            <div className="pt-2 border-t border-white/5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1.5">
                <span className="font-bold text-zinc-300">Выполнено:</span>
                <span className="text-[10px] text-zinc-500 font-mono">нажмите для ред. ✏️</span>
              </div>
              <div className="flex items-center space-x-1.5 text-[11px] text-zinc-400 flex-wrap gap-y-1">
                {(setsByExercise[currentPlanEx.name] || []).map((s, idx) => {
                  const st = s.set_type || 'normal';
                  if (st === 'warmup') {
                    return (
                      <button
                        key={s.id || idx}
                        type="button"
                        onClick={() => { triggerHaptic('light'); setEditingSet(s); }}
                        className="bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-mono font-bold text-[10px] px-2.5 py-1 rounded-lg flex items-center space-x-1 active:scale-95 transition cursor-pointer"
                        title="Нажмите, чтобы изменить или удалить"
                      >
                        <span className="text-[9px] bg-amber-500 text-gym-950 font-black px-1 rounded">W</span>
                        <span>{s.weight} кг × {s.reps}</span>
                        <span className="text-[8px] text-amber-400">✏️</span>
                      </button>
                    );
                  }
                  if (st === 'drop') {
                    return (
                      <button
                        key={s.id || idx}
                        type="button"
                        onClick={() => { triggerHaptic('light'); setEditingSet(s); }}
                        className="bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-300 font-mono font-bold text-[10px] px-2.5 py-1 rounded-lg flex items-center space-x-1 active:scale-95 transition cursor-pointer"
                        title="Нажмите, чтобы изменить или удалить"
                      >
                        <span className="text-[9px] bg-purple-500 text-white font-black px-1 rounded">D</span>
                        <span>{s.weight} кг × {s.reps}</span>
                        <span className="text-[8px] text-purple-400">✏️</span>
                      </button>
                    );
                  }
                  if (st === 'failure') {
                    return (
                      <button
                        key={s.id || idx}
                        type="button"
                        onClick={() => { triggerHaptic('light'); setEditingSet(s); }}
                        className="bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-mono font-bold text-[10px] px-2.5 py-1 rounded-lg flex items-center space-x-1 active:scale-95 transition cursor-pointer"
                        title="Нажмите, чтобы изменить или удалить"
                      >
                        <span className="text-[9px] bg-rose-500 text-white font-black px-1 rounded">F</span>
                        <span>{s.weight} кг × {s.reps}</span>
                        <span className="text-[8px] text-rose-400">✏️</span>
                      </button>
                    );
                  }
                  return (
                    <button
                      key={s.id || idx}
                      type="button"
                      onClick={() => { triggerHaptic('light'); setEditingSet(s); }}
                      className="bg-white/5 hover:bg-white/10 border border-white/10 px-2.5 py-1 rounded-lg text-white font-mono font-bold text-[10px] flex items-center space-x-1 active:scale-95 transition cursor-pointer"
                      title="Нажмите, чтобы изменить или удалить"
                    >
                      <span>#{s.set_number || idx + 1}: {s.weight} кг × {s.reps}</span>
                      <span className="text-[8px] text-zinc-400">✏️</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quick Skip link if gym equipment is taken */}
          {currentPlanIndex < plannedList.length - 1 && !isCurrentExCompleted && (
            <div className="text-center pt-0.5">
              <button
                onClick={() => setCurrentPlanIndex(prev => prev + 1)}
                className="text-[11px] text-zinc-500 hover:text-zinc-300 transition"
              >
                Тренажер занят? Пропустить ⏭
              </button>
            </div>
          )}
        </div>
      )}

      {/* Collapsed Accordion for All Done Sets of Today's Workout */}
      {activeWorkout.sets.length > 0 && (
        <div className="pt-1">
          <button
            onClick={() => setShowAllHistory(prev => !prev)}
            className="w-full text-center text-xs text-slate-400 hover:text-slate-200 py-2 bg-gym-900/60 rounded-xl border border-gym-800/60 flex items-center justify-center space-x-1.5 transition"
          >
            <span>📋 История всех подходов за тренировку ({activeWorkout.sets.length})</span>
            <span className="text-[10px]">{showAllHistory ? '▲ скрыть' : '▼ показать'}</span>
          </button>

          {showAllHistory && (
            <div className="mt-2 space-y-2 animate-in fade-in">
              {Object.keys(setsByExercise).map((exName) => (
                <div key={exName} className="bg-gym-900 border border-gym-800 rounded-2xl p-3 space-y-1">
                  <div className="flex items-center justify-between border-b border-gym-800/80 pb-1">
                    <span className="font-bold text-xs text-white">{exName}</span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {setsByExercise[exName].length} подх.
                    </span>
                  </div>
                  <div className="space-y-1 pt-1">
                    {setsByExercise[exName].map((s) => {
                      const st = s.set_type || 'normal';
                      return (
                        <div
                          key={s.id}
                          onClick={() => { triggerHaptic('light'); setEditingSet(s); }}
                          className="flex items-center justify-between text-xs font-mono py-1.5 px-2.5 rounded-xl bg-gym-950/70 hover:bg-gym-800/80 border border-transparent hover:border-gym-700 cursor-pointer active:scale-98 transition group"
                          title="Нажмите, чтобы изменить или удалить подход"
                        >
                          <div className="flex items-center space-x-1.5">
                            {st === 'warmup' && (
                              <span className="text-[9px] font-black bg-amber-500 text-gym-950 px-1 py-0.2 rounded">W</span>
                            )}
                            {st === 'drop' && (
                              <span className="text-[9px] font-black bg-purple-500 text-white px-1 py-0.2 rounded">D</span>
                            )}
                            {st === 'failure' && (
                              <span className="text-[9px] font-black bg-rose-500 text-white px-1 py-0.2 rounded">F</span>
                            )}
                            <span className="text-slate-400">Сет {s.set_number}</span>
                          </div>
                          <span className="text-white font-bold">{s.weight} кг × {s.reps}</span>
                          <div className="flex items-center space-x-2">
                            <span className="text-[10px] text-emerald-400">
                              {st !== 'warmup' ? `1ПМ: ${Math.round(s.weight * (1 + s.reps / 30) * 10) / 10} кг` : 'разминка'}
                            </span>
                            <span className="text-[11px] text-slate-500 group-hover:text-emerald-400 transition">✏️</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Swap Exercise Modal */}
      <SwapExerciseModal
        isOpen={showSwapModal}
        onClose={() => setShowSwapModal(false)}
        currentEx={currentPlanEx}
        exercises={exercises}
        onSwap={handleSwapExercise}
      />

      {/* Exercise Video & Technique Modal (Active Workout) */}
      <ExerciseVideoModal
        isOpen={showVideoModal}
        onClose={() => setShowVideoModal(false)}
        exerciseName={currentPlanEx?.name}
        warmupPyramid={currentPlanEx?.warmup_pyramid}
        guide={exerciseGuides[currentPlanEx?.name]}
      />

      {/* Exercise Technique Preview Modal (from Program Selection Cards) */}
      <ExerciseVideoModal
        isOpen={!!previewGuideEx}
        onClose={() => setPreviewGuideEx(null)}
        exerciseName={previewGuideEx?.name}
        warmupPyramid={previewGuideEx?.warmup_pyramid}
        guide={exerciseGuides[previewGuideEx?.name] || (previewGuideEx ? {
          name: previewGuideEx.name,
          local_video: previewGuideEx.image_url,
          primary_muscle: previewGuideEx.primary_muscle,
          tip: previewGuideEx.tip,
          warmup_pyramid: previewGuideEx.warmup_pyramid
        } : null)}
      />

      {/* Warmup Ladder Modal (Smart Pyramid) */}
      <WarmupLadderModal
        isOpen={showWarmupModal}
        onClose={() => setShowWarmupModal(false)}
        exerciseName={currentPlanEx?.name}
        targetWeight={currentPlanEx?.recommended_weight || weight}
        onSelectStep={(stepWeight, stepReps, stepType) => {
          setWeight(stepWeight);
          setReps(stepReps);
          setSetType(stepType);
        }}
      />

      {/* Food Photo Analysis & KBJU Nutrition Modal */}
      <FoodPhotoAnalysisModal
        isOpen={showNutritionModal}
        onClose={() => setShowNutritionModal(false)}
        userProfile={userProfile}
        initialTab={nutritionModalTab}
        onMealLogged={() => setNutritionRefreshKey(k => k + 1)}
      />

      {/* Edit Set Modal */}
      {editingSet && (
        <EditSetModal
          set={editingSet}
          onClose={() => setEditingSet(null)}
          onSave={handleSaveEditedSet}
          onDelete={handleDeleteEditedSet}
        />
      )}

      {/* Workout Complete Celebration Modal with XP, FitPoints, & PRs */}
      <WorkoutFinishCelebrationModal
        isOpen={!!finishResultModal}
        onClose={() => setFinishResultModal(null)}
        finishResult={finishResultModal}
      />
    </div>
  );
}

// ==========================================
// 📊 ANALYTICS SCREEN WITH STYLISH PICKER
// ==========================================
function AnalyticsScreen({ exercises, theme }) {
  const [selectedExId, setSelectedExId] = useState(exercises[0]?.id || '');
  const [showPickerModal, setShowPickerModal] = useState(false);
  const [metric, setMetric] = useState('max_weight');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const chartCanvasRef = useRef(null);
  const chartInstanceRef = useRef(null);

  useEffect(() => {
    if (!selectedExId && exercises.length > 0) {
      setSelectedExId(exercises[0].id);
    }
  }, [exercises]);

  useEffect(() => {
    if (!selectedExId) return;
    loadAnalytics(selectedExId);
  }, [selectedExId]);

  const loadAnalytics = async (exId) => {
    try {
      setLoading(true);
      const res = await fetch(`/api/analytics/${exId}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!data || !chartCanvasRef.current) return;
    const ctx = chartCanvasRef.current.getContext('2d');

    if (chartInstanceRef.current) {
      chartInstanceRef.current.destroy();
    }

    const labels = data.history.map(item => formatDate(item.date));
    let values = [];
    let metricLabel = 'Рабочий вес (кг)';

    if (metric === 'max_weight') {
      values = data.history.map(i => i.max_weight);
      metricLabel = 'Макс. рабочий вес (кг)';
    } else if (metric === 'estimated_1rm') {
      values = data.history.map(i => i.estimated_1rm);
      metricLabel = 'Расчетный 1ПМ (кг)';
    } else if (metric === 'total_volume') {
      values = data.history.map(i => i.total_volume);
      metricLabel = 'Общий тоннаж (кг)';
    }

    const gradient = ctx.createLinearGradient(0, 0, 0, 300);
    gradient.addColorStop(0, 'rgba(252, 76, 2, 0.40)');
    gradient.addColorStop(1, 'rgba(252, 76, 2, 0.0)');

    const isLight = document.documentElement.classList.contains('theme-neu-light') || document.body.classList.contains('theme-neu-light');

    chartInstanceRef.current = new Chart(ctx, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          {
            label: metricLabel,
            data: values,
            borderColor: '#fc4c02',
            backgroundColor: gradient,
            borderWidth: 3,
            fill: true,
            tension: 0.35,
            pointBackgroundColor: '#fc4c02',
            pointBorderColor: isLight ? '#ffffff' : '#0f1013',
            pointBorderWidth: 2,
            pointRadius: 5,
            pointHoverRadius: 7,
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: isLight ? '#ffffff' : '#121316',
            titleColor: isLight ? '#0f172a' : '#ffffff',
            bodyColor: '#fc4c02',
            borderColor: isLight ? 'rgba(0, 0, 0, 0.1)' : 'rgba(255, 255, 255, 0.1)',
            borderWidth: 1,
            padding: 10,
            displayColors: false,
            callbacks: {
              label: (ctx) => `${ctx.parsed.y} кг`
            }
          }
        },
        scales: {
          x: {
            grid: { color: isLight ? 'rgba(0, 0, 0, 0.06)' : 'rgba(255, 255, 255, 0.05)' },
            ticks: { color: isLight ? '#64748b' : '#9ca3af', font: { size: 10 } }
          },
          y: {
            grid: { color: isLight ? 'rgba(0, 0, 0, 0.06)' : 'rgba(255, 255, 255, 0.05)' },
            ticks: { color: isLight ? '#64748b' : '#9ca3af', font: { size: 10 } },
            beginAtZero: false
          }
        }
      }
    });

    return () => {
      if (chartInstanceRef.current) chartInstanceRef.current.destroy();
    };
  }, [data, metric, theme]);

  const selectedExObj = exercises.find(e => e.id == selectedExId);

  return (
    <div className="space-y-4">
      {/* Exercise Picker Trigger Card (Strava Segment Selector) */}
      <div className="bg-[#18191d] border border-white/10 rounded-3xl p-4 shadow-xl">
        <label className="text-[10px] font-black text-zinc-400 uppercase tracking-wider block mb-1.5 font-mono">
          Упражнение для анализа
        </label>
        <div
          onClick={() => setShowPickerModal(true)}
          className="w-full bg-[#121316] border border-white/10 hover:border-[#fc4c02]/60 rounded-2xl px-4 py-3 flex items-center justify-between cursor-pointer transition active:scale-98"
        >
          <div className="space-y-0.5 truncate pr-2">
            <span className="font-extrabold text-sm text-white block truncate">
              {selectedExObj?.name || 'Выберите упражнение'}
            </span>
            <span className={`inline-block text-[10px] font-bold px-2 py-0.2 rounded border ${categoryColors[selectedExObj?.category] || categoryColors['Базовые']}`}>
              {selectedExObj?.category || 'Базовые'}
            </span>
          </div>
          <div className="text-zinc-400 flex items-center space-x-1">
            <span className="text-xs text-[#fc4c02] font-black uppercase">Выбрать</span>
            <Icons.ChevronDown />
          </div>
        </div>

        {/* Metric Selector Pills (Strava Segments Control) */}
        <div className="grid grid-cols-3 gap-1.5 mt-3">
          <button
            onClick={() => setMetric('max_weight')}
            className={`py-2 px-1 text-center rounded-xl text-xs font-bold transition active:scale-95 cursor-pointer ${
              metric === 'max_weight' ? 'bg-[#fc4c02] text-white font-black shadow-md shadow-[#fc4c02]/25' : 'bg-[#121316] text-zinc-400 hover:text-white border border-white/5'
            }`}
          >
            Рабочий вес
          </button>
          <button
            onClick={() => setMetric('estimated_1rm')}
            className={`py-2 px-1 text-center rounded-xl text-xs font-bold transition active:scale-95 cursor-pointer ${
              metric === 'estimated_1rm' ? 'bg-[#fc4c02] text-white font-black shadow-md shadow-[#fc4c02]/25' : 'bg-[#121316] text-zinc-400 hover:text-white border border-white/5'
            }`}
          >
            1ПМ (Макс)
          </button>
          <button
            onClick={() => setMetric('total_volume')}
            className={`py-2 px-1 text-center rounded-xl text-xs font-bold transition active:scale-95 cursor-pointer ${
              metric === 'total_volume' ? 'bg-[#fc4c02] text-white font-black shadow-md shadow-[#fc4c02]/25' : 'bg-[#121316] text-zinc-400 hover:text-white border border-white/5'
            }`}
          >
            Тоннаж
          </button>
        </div>
      </div>

      {/* Chart Canvas Card */}
      <div className="bg-[#18191d] border border-white/10 rounded-3xl p-4 shadow-xl">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center space-x-2 min-w-0">
            <div className="w-2.5 h-2.5 rounded-full bg-[#fc4c02]" />
            <h3 className="font-extrabold text-sm text-white truncate max-w-[220px]">{selectedExObj?.name}</h3>
          </div>
          <span className="text-[10px] text-zinc-400 bg-zinc-800/80 border border-white/5 px-2.5 py-0.5 rounded-full font-mono font-bold">
            {data?.history?.length || 0} сессий
          </span>
        </div>

        <div className="h-56 w-full relative">
          {loading && (
            <div className="absolute inset-0 bg-[#121316]/80 flex items-center justify-center z-10 rounded-2xl backdrop-blur-xs">
              <span className="text-xs text-[#fc4c02] font-black uppercase tracking-wider font-mono">Обновление графика...</span>
            </div>
          )}

          {data?.history?.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-4">
              <p className="text-xs text-zinc-400">Пока нет записей для этого упражнения.</p>
              <p className="text-[11px] text-zinc-500 mt-1">Запишите подходы в тренировке.</p>
            </div>
          ) : (
            <canvas ref={chartCanvasRef}></canvas>
          )}
        </div>
      </div>

      {/* Records Cards (Strava PR Trophy Style) */}
      {data && (
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-[#18191d] border border-white/10 rounded-2xl p-3.5 flex items-center space-x-3 shadow-md">
            <div className="w-10 h-10 rounded-xl bg-[#fc4c02]/15 flex items-center justify-center border border-[#fc4c02]/30 text-lg">
              🏆
            </div>
            <div>
              <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wide font-mono">Рекорд веса (PR)</p>
              <p className="text-lg font-black text-[#fc4c02] font-mono">{data.personal_record_weight} кг</p>
            </div>
          </div>

          <div className="bg-[#18191d] border border-white/10 rounded-2xl p-3.5 flex items-center space-x-3 shadow-md">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 flex items-center justify-center border border-amber-500/30 text-amber-400">
              <Icons.Dumbbell />
            </div>
            <div>
              <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wide font-mono">Лучший тоннаж</p>
              <p className="text-lg font-black text-amber-400 font-mono">{data.personal_record_volume} кг</p>
            </div>
          </div>
        </div>
      )}

      {/* Modal Picker */}
      <ExercisePickerModal 
        isOpen={showPickerModal} 
        onClose={() => setShowPickerModal(false)} 
        exercises={exercises} 
        selectedId={selectedExId} 
        onSelect={(id) => setSelectedExId(id)} 
      />
    </div>
  );
}

// ==========================================
// ✏️ MODAL FOR EDITING / DELETING A LOGGED SET
// ==========================================
function EditSetModal({ set, onClose, onSave, onDelete }) {
  if (!set) return null;

  const [weight, setWeight] = useState(set.weight !== undefined ? String(set.weight) : '20');
  const [reps, setReps] = useState(set.reps !== undefined ? String(set.reps) : '10');
  const [setType, setSetType] = useState(set.set_type || 'normal');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const adjustWeight = (delta) => {
    triggerHaptic('light');
    setWeight(prev => String(Math.max(0, Math.round(((parseFloat(prev) || 0) + delta) * 10) / 10)));
  };

  const adjustReps = (delta) => {
    triggerHaptic('light');
    setReps(prev => String(Math.max(1, (parseInt(prev, 10) || 1) + delta)));
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    try {
      await onSave({
        weight: parseFloat(weight) || 0,
        reps: parseInt(reps, 10) || 1,
        set_type: setType,
        set_number: set.set_number
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete(set.id);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3.5 overflow-y-auto animate-in fade-in duration-150">
      <div className="bg-gym-900 border border-gym-800 rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl animate-in zoom-in-95 my-auto">
        {/* Header */}
        <div className="flex items-start justify-between pb-2 border-b border-gym-800/80">
          <div>
            <span className="text-[10px] font-black text-emerald-400 uppercase tracking-widest block">
              Редактирование подхода
            </span>
            <h3 className="text-base font-black text-white leading-tight mt-0.5">
              {set.exercise_name || 'Упражнение'}
            </h3>
            <span className="text-xs text-slate-400 font-mono mt-0.5 block">
              Подход #{set.set_number || 1}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gym-800 hover:bg-gym-700 text-slate-400 hover:text-white flex items-center justify-center text-sm active:scale-95 transition"
          >
            ✕
          </button>
        </div>

        {/* Set Type Pills */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
            Тип подхода
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { id: 'normal', label: 'Обычный', badge: '⚪' },
              { id: 'warmup', label: 'Разминка', badge: '🟡' },
              { id: 'drop', label: 'Дроп-сет', badge: '🟣' },
              { id: 'failure', label: 'Отказ', badge: '🔴' }
            ].map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => { triggerHaptic('light'); setSetType(t.id); }}
                className={`py-2 px-1 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center space-y-0.5 transition active:scale-95 ${
                  setType === t.id
                    ? t.id === 'warmup'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300 ring-1 ring-amber-400'
                      : t.id === 'drop'
                      ? 'bg-purple-500/20 border-purple-400 text-purple-300 ring-1 ring-purple-400'
                      : t.id === 'failure'
                      ? 'bg-rose-500/20 border-rose-400 text-rose-300 ring-1 ring-rose-400'
                      : 'bg-emerald-500/20 border-emerald-400 text-emerald-300 ring-1 ring-emerald-400'
                    : 'bg-gym-950/80 border-gym-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>{t.badge}</span>
                <span className="text-[10px] leading-tight text-center">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Steppers for Weight & Reps */}
        <div className="grid grid-cols-2 gap-2.5">
          {/* Weight */}
          <div className="bg-gym-950/90 border border-gym-800 rounded-2xl p-3 flex flex-col items-center justify-between">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
              Вес (кг)
            </span>
            <div className="flex items-center justify-between w-full my-2 px-0.5">
              <button
                type="button"
                onClick={() => adjustWeight(-2.5)}
                className="w-8 h-8 rounded-xl bg-gym-800 active:bg-gym-700 text-slate-200 font-bold text-xs flex items-center justify-center active:scale-90 transition"
              >
                -2.5
              </button>
              <input
                type="text"
                inputMode="decimal"
                value={weight}
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.target.select()}
                onChange={(e) => setWeight(cleanNumericInput(e.target.value, true))}
                className="w-16 text-center bg-transparent text-2xl font-black text-white focus:outline-none font-mono"
              />
              <button
                type="button"
                onClick={() => adjustWeight(+2.5)}
                className="w-8 h-8 rounded-xl bg-emerald-500/20 active:bg-emerald-500/40 text-emerald-400 border border-emerald-500/40 font-bold text-xs flex items-center justify-center active:scale-90 transition"
              >
                +2.5
              </button>
            </div>
            <div className="flex space-x-1.5 w-full justify-center">
              <button type="button" onClick={() => adjustWeight(-5)} className="text-[10px] font-mono text-slate-400 bg-gym-900 px-2 py-0.5 rounded-lg border border-gym-800 active:bg-gym-800">-5</button>
              <button type="button" onClick={() => adjustWeight(+5)} className="text-[10px] font-mono text-emerald-400/90 bg-gym-900 px-2 py-0.5 rounded-lg border border-gym-800 active:bg-gym-800">+5</button>
            </div>
          </div>

          {/* Reps */}
          <div className="bg-gym-950/90 border border-gym-800 rounded-2xl p-3 flex flex-col items-center justify-between">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
              Повторения
            </span>
            <div className="flex items-center justify-between w-full my-2 px-0.5">
              <button
                type="button"
                onClick={() => adjustReps(-1)}
                className="w-8 h-8 rounded-xl bg-gym-800 active:bg-gym-700 text-slate-200 font-bold text-sm flex items-center justify-center active:scale-90 transition"
              >
                -1
              </button>
              <input
                type="text"
                inputMode="numeric"
                value={reps}
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.target.select()}
                onChange={(e) => setReps(cleanNumericInput(e.target.value, false))}
                className="w-16 text-center bg-transparent text-2xl font-black text-white focus:outline-none font-mono"
              />
              <button
                type="button"
                onClick={() => adjustReps(+1)}
                className="w-8 h-8 rounded-xl bg-sky-500/20 active:bg-sky-500/40 text-sky-400 border border-sky-500/40 font-bold text-sm flex items-center justify-center active:scale-90 transition"
              >
                +1
              </button>
            </div>
            <div className="flex space-x-1 w-full justify-center">
              {[8, 10, 12].map(r => (
                <button
                  key={r}
                  type="button"
                  onClick={() => { triggerHaptic('light'); setReps(String(r)); }}
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-lg border ${parseInt(reps, 10) === r ? 'bg-sky-500 text-gym-950 font-bold border-sky-400' : 'bg-gym-900 text-slate-400 border-gym-800 active:bg-gym-800'}`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex space-x-2 pt-2 border-t border-gym-800/80">
          <button
            type="button"
            disabled={isDeleting || isSaving}
            onClick={handleDelete}
            className="px-3.5 py-3 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 font-bold text-xs flex items-center justify-center space-x-1.5 active:scale-95 transition"
          >
            <span>🗑️</span>
            <span>{isDeleting ? 'Удаление...' : 'Удалить'}</span>
          </button>
          
          <button
            type="button"
            disabled={isSaving || isDeleting}
            onClick={handleSave}
            className="flex-1 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-gym-950 font-black text-xs uppercase tracking-wider flex items-center justify-center space-x-1.5 shadow-lg shadow-emerald-500/20 active:scale-95 transition"
          >
            <span>✓</span>
            <span>{isSaving ? 'Сохранение...' : 'Сохранить изменения'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 📱 MODAL FOR PWA INSTALL & TELEGRAM ACCOUNT SWITCH
// ==========================================
function AccountModal({ isOpen, onClose, userProfile, onUserChanged }) {
  if (!isOpen) return null;

  const currentUser = getTelegramUser();
  const [tgInput, setTgInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [activeGuideTab, setActiveGuideTab] = useState('ios'); // 'ios' | 'android'
  const [canInstallPwa, setCanInstallPwa] = useState(Boolean(deferredPwaInstallPrompt));
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const handlePwaReady = () => setCanInstallPwa(Boolean(deferredPwaInstallPrompt));
    window.addEventListener('gym-pwa-install-ready', handlePwaReady);
    return () => window.removeEventListener('gym-pwa-install-ready', handlePwaReady);
  }, []);

  const cleanTgId = currentUser.id.startsWith('tg_') 
    ? currentUser.id.replace('tg_', '') 
    : (currentUser.id.startsWith('u_') ? '' : currentUser.id);

  const personalUrl = getPersonalAppUrl();

  const handleCopyLink = () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(personalUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = personalUrl;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      triggerHaptic('success');
      setTimeout(() => setCopied(false), 3000);
    } catch (e) {
      prompt('Скопируйте вашу персональную ссылку:', personalUrl);
    }
  };

  const handleLogin = (idToUse) => {
    const val = String(idToUse || tgInput || '').trim();
    if (!val) {
      alert('Пожалуйста, введите ваш Telegram ID (цифры)');
      return;
    }
    const clean = val.replace(/\D/g, '');
    if (!clean) {
      alert('Telegram ID должен содержать цифры');
      return;
    }
    triggerHaptic('success');
    const fullId = 'tg_' + clean;
    const name = clean === '591306946' ? 'DEBOOSTER' : 'Атлет';
    try {
      localStorage.setItem('gym_tracker_explicit_tg_id', fullId);
      localStorage.setItem('gym_tracker_active_tg_id', fullId);
      localStorage.setItem('gym_tracker_tg_id', fullId);
      localStorage.setItem('gym_tracker_user_id', fullId);
      localStorage.setItem('gym_tracker_user_name', name);

      // Clean address bar so no stale query param remains
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch (e) {}

    // Reload with clean root URL so it is never trapped with old query params!
    window.location.href = window.location.origin + window.location.pathname;
  };

  const handleLogout = () => {
    if (!confirm('Вы уверены, что хотите выйти из текущего аккаунта на этом устройстве?')) return;
    triggerHaptic('medium');
    try {
      localStorage.removeItem('gym_tracker_explicit_tg_id');
      localStorage.removeItem('gym_tracker_active_tg_id');
      localStorage.removeItem('gym_tracker_tg_id');
      localStorage.removeItem('gym_tracker_user_id');
      localStorage.removeItem('gym_tracker_user_name');
      localStorage.removeItem(AUTH_TOKEN_KEY);
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch (e) {}
    window.location.href = window.location.origin + window.location.pathname;
  };

  const handleInstallClick = async () => {
    if (!deferredPwaInstallPrompt) {
      alert('Для установки на iPhone используйте меню «Поделиться» ⎋ -> «На экран «Домой»» в Safari.');
      return;
    }
    setInstalling(true);
    try {
      deferredPwaInstallPrompt.prompt();
      const choiceResult = await deferredPwaInstallPrompt.userChoice;
      if (choiceResult && choiceResult.outcome === 'accepted') {
        triggerHaptic('success');
      }
      deferredPwaInstallPrompt = null;
      setCanInstallPwa(false);
    } catch (e) {
      console.warn('PWA prompt error:', e);
    } finally {
      setInstalling(false);
    }
  };

  const isStandalone = isStandalonePWA();
  const isTg = isInsideTelegram();

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200 safe-top safe-bottom">
      <div className="bg-gym-900 border border-gym-800 w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl safe-bottom">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gym-800 pb-3">
          <div className="flex items-center space-x-2.5">
            <img 
              src="/static/app-icon.png" 
              alt="GymTracker" 
              className="w-10 h-10 rounded-2xl shadow-lg border border-gym-700/80 object-cover shrink-0" 
            />
            <div>
              <h3 className="text-base font-black text-white leading-tight">
                Веб-приложение (PWA) и Аккаунт
              </h3>
              <p className="text-[11px] text-slate-400">
                Запуск в Safari, Chrome и на экране телефона
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gym-800 hover:bg-gym-700 text-slate-400 hover:text-white flex items-center justify-center text-sm active:scale-95 transition"
          >
            ✕
          </button>
        </div>

        {/* Current status pill */}
        <div className="bg-gym-950 border border-gym-800 rounded-2xl p-3 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <span className="text-lg">
              {isStandalone ? '🚀' : isTg ? '✈️' : '🌐'}
            </span>
            <div>
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Текущий режим</span>
              <span className="text-xs font-black text-white">
                {isStandalone ? 'Автономное PWA (Экран Домой)' : isTg ? 'Telegram Mini App' : 'Веб-браузер'}
              </span>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <div className="text-right">
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Аккаунт</span>
              <span className="text-xs font-mono font-bold text-emerald-400">
                {currentUser.id}
              </span>
            </div>
            {!isTg && (
              <button
                type="button"
                onClick={handleLogout}
                className="text-[10px] text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 px-2 py-1 rounded-lg transition active:scale-95 cursor-pointer ml-1"
                title="Выйти из этого аккаунта"
              >
                Выйти
              </button>
            )}
          </div>
        </div>

        {/* 1. Personal Direct Link */}
        <div className="bg-gym-950/80 border border-gym-800 rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-sky-400 uppercase tracking-wider">
              🔗 Ваша персональная ссылка
            </span>
            <span className="text-[10px] text-slate-500 font-mono">1 клик для входа</span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Откройте эту ссылку в <strong>Safari</strong> или <strong>Chrome</strong> на телефоне, чтобы сразу подгрузились все ваши тренировки и история:
          </p>
          <div className="bg-gym-900 border border-gym-800 rounded-xl p-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-300 truncate select-all">
              {personalUrl}
            </span>
            <button
              type="button"
              onClick={handleCopyLink}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition shrink-0 active:scale-95 ${
                copied 
                  ? 'bg-emerald-500 text-gym-950 font-black' 
                  : 'bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/40 hover:bg-sky-500/30'
              }`}
            >
              {copied ? '✓ Скопировано' : '📋 Скопировать'}
            </button>
          </div>
        </div>

        {/* 2. One-click install button if Chrome prompt is available */}
        {canInstallPwa && (
          <button
            type="button"
            disabled={installing}
            onClick={handleInstallClick}
            className="w-full py-3.5 bg-gradient-to-r from-sky-500 to-emerald-500 text-gym-950 font-black text-sm rounded-2xl shadow-lg active:scale-95 transition flex items-center justify-center space-x-2"
          >
            <span>⚡</span>
            <span>{installing ? 'Установка...' : 'УСТАНОВИТЬ НА ЭКРАН ТЕЛЕФОНА (1 КЛИК)'}</span>
          </button>
        )}

        {/* 3. Visual Step-by-Step Install Guide */}
        <div className="bg-gym-950/80 border border-gym-800 rounded-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-emerald-400 uppercase tracking-wider">
              📲 Как добавить на экран телефона
            </span>
            <div className="flex bg-gym-900 rounded-xl p-0.5 border border-gym-800">
              <button
                type="button"
                onClick={() => setActiveGuideTab('ios')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition ${
                  activeGuideTab === 'ios' ? 'bg-gym-800 text-white shadow-sm' : 'text-slate-400'
                }`}
              >
                🍏 iPhone
              </button>
              <button
                type="button"
                onClick={() => setActiveGuideTab('android')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition ${
                  activeGuideTab === 'android' ? 'bg-gym-800 text-white shadow-sm' : 'text-slate-400'
                }`}
              >
                🤖 Android
              </button>
            </div>
          </div>

          {activeGuideTab === 'ios' ? (
            <div className="space-y-2 text-xs text-slate-300">
              <div className="flex items-start space-x-2.5 bg-gym-900/60 p-2.5 rounded-xl border border-gym-800/60">
                <span className="w-5 h-5 rounded-full bg-sky-500/20 text-sky-400 flex items-center justify-center font-bold text-[11px] shrink-0">1</span>
                <div>
                  <p className="font-bold text-white">Откройте персональную ссылку в Safari</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">В штатном браузере Safari на iPhone (не внутри Telegram).</p>
                </div>
              </div>

              <div className="flex items-start space-x-2.5 bg-gym-900/60 p-2.5 rounded-xl border border-gym-800/60">
                <span className="w-5 h-5 rounded-full bg-sky-500/20 text-sky-400 flex items-center justify-center font-bold text-[11px] shrink-0">2</span>
                <div>
                  <p className="font-bold text-white">Нажмите кнопку «Поделиться» ⎋</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Квадратная иконка со стрелочкой вверх по центру нижней панели Safari.</p>
                </div>
              </div>

              <div className="flex items-start space-x-2.5 bg-gym-900/60 p-2.5 rounded-xl border border-gym-800/60">
                <span className="w-5 h-5 rounded-full bg-sky-500/20 text-sky-400 flex items-center justify-center font-bold text-[11px] shrink-0">3</span>
                <div>
                  <p className="font-bold text-white">Выберите пункт «На экран «Домой»» ➕</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Прокрутите список действий вниз и нажмите «На экран «Домой»», затем вверху справа нажмите «Добавить».</p>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-300">
                ✨ <strong>Готово!</strong> Приложение появится на рабочем столе с фирменной иконкой. Оно открывается на весь экран без адресной строки и кэширует тренировки автономно.
              </div>
            </div>
          ) : (
            <div className="space-y-2 text-xs text-slate-300">
              <div className="flex items-start space-x-2.5 bg-gym-900/60 p-2.5 rounded-xl border border-gym-800/60">
                <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-[11px] shrink-0">1</span>
                <div>
                  <p className="font-bold text-white">Откройте персональную ссылку в Google Chrome</p>
                </div>
              </div>

              <div className="flex items-start space-x-2.5 bg-gym-900/60 p-2.5 rounded-xl border border-gym-800/60">
                <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-[11px] shrink-0">2</span>
                <div>
                  <p className="font-bold text-white">Нажмите на три точки ⋮ в правом верхнем углу</p>
                </div>
              </div>

              <div className="flex items-start space-x-2.5 bg-gym-900/60 p-2.5 rounded-xl border border-gym-800/60">
                <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-[11px] shrink-0">3</span>
                <div>
                  <p className="font-bold text-white">Выберите «Установить приложение» или «Добавить на главный экран»</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 4. Switch / Connect Telegram ID */}
        <div className="bg-gym-950/80 border border-gym-800 rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-amber-400 uppercase tracking-wider">
              🔑 Вход по Telegram ID
            </span>
            <span className="text-[10px] text-slate-500">Синхронизация истории</span>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            Если вы открыли приложение на новом устройстве или хотите сменить аккаунт, введите свой Telegram ID:
          </p>

          <div className="flex space-x-2">
            <input
              type="text"
              inputMode="numeric"
              placeholder="Например: 123456789"
              value={tgInput}
              onChange={(e) => setTgInput(cleanNumericInput(e.target.value, false))}
              className="flex-1 bg-gym-900 border border-gym-800 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              onClick={() => handleLogin()}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-gym-950 font-black text-xs rounded-xl shadow-md active:scale-95 transition shrink-0 cursor-pointer"
            >
              Войти
            </button>
          </div>

          {/* Hint: How to find Telegram ID */}
          <div className="bg-gym-900/60 border border-gym-800/80 rounded-xl p-3 text-[11px] space-y-1.5 text-slate-400 leading-relaxed">
            <div className="flex items-center space-x-1.5 text-amber-400 font-bold">
              <span>💡</span>
              <span>Как узнать свой Telegram ID:</span>
            </div>
            <p>
              1. Откройте в Telegram бота <a href="https://t.me/userinfobot" target="_blank" rel="noopener noreferrer" className="text-sky-400 hover:underline font-mono font-bold">@userinfobot</a> или <a href="https://t.me/getmyid_bot" target="_blank" rel="noopener noreferrer" className="text-sky-400 hover:underline font-mono font-bold">@getmyid_bot</a>.
            </p>
            <p>
              2. Отправьте команду <strong className="text-white">/start</strong> — бот сразу напишет ваш числовой <strong className="text-emerald-400 font-mono">Id</strong> (набор цифр).
            </p>
            <p>
              3. Вставьте это число в поле выше и нажмите <strong>«Войти»</strong>, чтобы мгновенно подгрузить ваши тренировки.
            </p>
          </div>
        </div>

        {/* Notifications info */}
        <div className="bg-gym-950/40 border border-gym-800/40 rounded-xl p-3 text-[11px] text-slate-400 leading-relaxed space-y-1">
          <p className="font-bold text-slate-300">🔔 Звуковые оповещения таймера в PWA:</p>
          <p>
            Когда вы тренируетесь в автономном приложении на телефоне, таймер отдыха издает звуковой сигнал прямо на устройстве, а бот дублирует пуш-уведомление в ваш Telegram.
          </p>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 📋 SHARED TELEGRAM WORKOUT REPORT PARSER
// ==========================================
function parseTelegramWorkoutReport(text) {
  if (!text || !text.trim()) return { title: null, date: null, time: null, exercises: [] };
  const months = {
    'янв': '01', 'фев': '02', 'мар': '03', 'апр': '04', 'май': '05', 'мая': '05',
    'июн': '06', 'июл': '07', 'авг': '08', 'сен': '09', 'окт': '10', 'ноя': '11', 'дек': '12'
  };
  const lines = text.split('\n');
  let parsedTitle = null;
  let parsedDate = null;
  let parsedTime = null;
  const exercises = [];
  const ignoreKeywords = ['поднятый тоннаж', 'выполнено подходов', 'спец-сеты', 'совет тренера', 'выполненные упражнения', 'отчет'];

  for (let rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const lineLower = line.toLowerCase();

    // Check for title: e.g. 🎯 День 2: Pull (Тяни) — Вариант А or День 1: Push...
    if (!parsedTitle && (line.includes('🎯') || lineLower.startsWith('день '))) {
      parsedTitle = line.replace(/^[🎯\s*#]+/, '').trim();
      continue;
    }

    // Check for date: e.g. 📅 1 октября, 17:30 or 📅 2026-10-04 or 4 октября
    if (!parsedDate && (line.includes('📅') || /^\d{1,2}\s+[а-яё]+/i.test(line))) {
      const isoMatch = line.match(/(\d{4})-(\d{2})-(\d{2})/);
      if (isoMatch) {
        parsedDate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
      } else {
        const dateMatch = line.match(/(\d{1,2})\s+([а-яё]+)(?:[,\s]+(\d{1,2}:\d{2}))?/i);
        if (dateMatch) {
          const d = dateMatch[1].padStart(2, '0');
          const mStr = dateMatch[2].toLowerCase();
          let m = '01';
          for (const [key, val] of Object.entries(months)) {
            if (mStr.startsWith(key)) {
              m = val;
              break;
            }
          }
          const y = new Date().getFullYear();
          parsedDate = `${y}-${m}-${d}`;
          if (dateMatch[3]) parsedTime = dateMatch[3];
        }
      }
      continue;
    }

    if (ignoreKeywords.some(kw => lineLower.includes(kw))) continue;

    // Clean leading bullet points, numbers, asterisks, dashes, spaces
    const cleaned = line.replace(/^[•\*\-\d\.\)\s]+/, '').trim();
    if (!cleaned) continue;

    // Pattern 1: contains подход / сет / set (e.g. • Подтягивания: 3 подход. (макс. 20.0 кг × 7))
    const setsMatch = cleaned.match(/[:–\-]?\s*(\d+)\s*(?:подход|сет|set)[^\d]*/i);
    if (setsMatch) {
      const setsCount = parseInt(setsMatch[1], 10) || 3;
      const prefix = cleaned.substring(0, setsMatch.index);
      const exName = prefix.replace(/[\*_\s:]+$/g, '').trim();
      const remainder = cleaned.substring(setsMatch.index + setsMatch[0].length);

      let weight = 0;
      let reps = 10;

      const wrMatch = remainder.match(/(?:макс\.\s*)?[\(\*]?\s*(\d+(?:[.,]\d+)?)\s*кг[\*\)]?\s*[×xх\*\-]\s*\*?(\d+)/i);
      if (wrMatch) {
        weight = parseFloat(wrMatch[1].replace(',', '.')) || 0;
        reps = parseInt(wrMatch[2], 10) || 10;
      } else {
        const wMatch = remainder.match(/(?:макс\.\s*|по\s*)?[\(\*]?\s*(\d+(?:[.,]\d+)?)\s*кг/i);
        if (wMatch) weight = parseFloat(wMatch[1].replace(',', '.')) || 0;
        const rMatch = remainder.match(/[×xх\*]\s*(\d+)|(?:на\s*)?(\d+)\s*(?:повт|раз)/i);
        if (rMatch) reps = parseInt(rMatch[1] || rMatch[2], 10) || 10;
      }

      if (exName && exName.length > 1 && !ignoreKeywords.some(kw => exName.toLowerCase().includes(kw))) {
        exercises.push({
          exercise_name: exName,
          sets_count: setsCount,
          weight: isNaN(weight) ? 0 : weight,
          reps: isNaN(reps) ? 10 : reps
        });
        continue;
      }
    }

    // Pattern 2: Exercise: 3 x 50 кг x 10
    const colParts = cleaned.split(':');
    if (colParts.length >= 2) {
      const exName = colParts[0].replace(/[\*_]/g, '').trim();
      const rest = colParts.slice(1).join(':').trim();
      const nums = rest.match(/\d+(?:[.,]\d+)?/g);
      if (nums && nums.length >= 3 && exName && exName.length > 1 && !ignoreKeywords.some(kw => exName.toLowerCase().includes(kw))) {
        exercises.push({
          exercise_name: exName,
          sets_count: parseInt(nums[0], 10) || 3,
          weight: parseFloat(nums[1].replace(',', '.')) || 0,
          reps: parseInt(nums[2], 10) || 10
        });
      }
    }
  }

  return { title: parsedTitle, date: parsedDate, time: parsedTime, exercises };
}

// ==========================================
// ➕ MODAL FOR ADDING PAST WORKOUTS
// ==========================================
function AddPastWorkoutModal({ isOpen, onClose, exercises = [], onSaved }) {
  if (!isOpen) return null;

  const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
  const [date, setDate] = useState(yesterday);
  const [time, setTime] = useState('18:00');
  const [title, setTitle] = useState('День 1: Push (Жим & Грудь)');
  const [notes, setNotes] = useState('Внесено вручную');
  const [rows, setRows] = useState([
    { exercise_name: 'Жим в Хаммере', weight: 40, reps: 10, sets_count: 3 },
    { exercise_name: 'Жим гантелей на наклонной скамье (30°)', weight: 20, reps: 10, sets_count: 3 }
  ]);
  const [pasteText, setPasteText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const applyReportData = (parsed) => {
    let appliedAny = false;
    if (parsed.date) {
      setDate(parsed.date);
      appliedAny = true;
    }
    if (parsed.time) {
      setTime(parsed.time);
      appliedAny = true;
    }
    if (parsed.title) {
      setTitle(parsed.title);
      appliedAny = true;
    }
    if (parsed.exercises && parsed.exercises.length > 0) {
      setRows(parsed.exercises);
      appliedAny = true;
    }
    if (appliedAny) {
      setShowPasteBox(false);
      triggerHaptic('success');
      return true;
    }
    return false;
  };

  const handleParseTelegramReport = () => {
    if (!pasteText.trim()) return;
    const parsed = parseTelegramWorkoutReport(pasteText);
    if (!applyReportData(parsed)) {
      alert('Не удалось распознать упражнения из текста отчета. Убедитесь, что скопирован полный отчет или добавьте упражнения вручную.');
    }
  };

  const handleQuickPasteClick = async () => {
    let clipboardText = '';
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
        clipboardText = await navigator.clipboard.readText();
      }
    } catch (e) {
      console.log('Clipboard read note:', e);
    }

    if (clipboardText && clipboardText.trim()) {
      const parsed = parseTelegramWorkoutReport(clipboardText);
      if (applyReportData(parsed)) {
        return;
      }
      setPasteText(clipboardText);
      setShowPasteBox(true);
      return;
    }

    setShowPasteBox(prev => !prev);
  };

  const addRow = () => {
    setRows(prev => [...prev, { exercise_name: exercises[0]?.name || 'Упражнение', weight: 40, reps: 10, sets_count: 3 }]);
  };

  const updateRow = (idx, field, val) => {
    setRows(prev => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], [field]: val };
      return copy;
    });
  };

  const removeRow = (idx) => {
    setRows(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const timeClean = (time && /^\d{1,2}:\d{2}$/.test(time.trim())) ? `${time.trim()}:00` : '18:00:00';
      const startTimeStr = `${date} ${timeClean}`;
      const endTimeStr = `${date} 19:30:00`;
      
      const flatSets = [];
      rows.forEach(r => {
        const count = Math.max(1, parseInt(r.sets_count, 10) || 1);
        for (let i = 1; i <= count; i++) {
          flatSets.push({
            exercise_name: r.exercise_name || 'Упражнение',
            weight: parseFloat(r.weight) || 0,
            reps: parseInt(r.reps, 10) || 10,
            set_type: 'normal',
            set_number: i
          });
        }
      });

      const totalVol = flatSets.reduce((sum, s) => sum + (s.weight * s.reps), 0);
      const workoutObj = {
        id: 'w_' + startTimeStr.replace(/\D/g, ''),
        title: title || 'Силовая тренировка',
        start_time: startTimeStr,
        end_time: endTimeStr,
        notes: notes || '',
        total_sets: flatSets.length,
        total_volume: totalVol,
        sets: flatSets
      };

      // Payload for backend sync: id should be null so backend creates or matches by start_time
      const apiPayload = {
        ...workoutObj,
        id: (typeof workoutObj.id === 'number' && workoutObj.id > 0) ? workoutObj.id : null
      };

      const res = await fetch('/api/workouts/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workouts: [apiPayload] })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        console.error('Save workout error:', res.status, errData);
        alert('Ошибка при сохранении тренировки: ' + (errData.detail || res.statusText || 'Сервер отклонил запрос'));
        return;
      }

      // Also save to client localStorage so it never disappears on restart
      try {
        const uId = getTelegramUser().id;
        const uKey = 'gym_tracker_full_workouts_' + uId;
        const stored = JSON.parse(localStorage.getItem(uKey) || '[]');
        const updated = [workoutObj, ...stored.filter(w => w.start_time !== workoutObj.start_time)];
        localStorage.setItem(uKey, JSON.stringify(updated));
        localStorage.setItem('gym_tracker_full_workouts_backup', JSON.stringify(updated));
        localStorage.setItem('gym_tracker_history_' + uId, JSON.stringify(updated));
      } catch (e) {}

      if (typeof onSaved === 'function') onSaved();
      triggerHaptic('success');
      onClose();
    } catch (err) {
      alert('Ошибка соединения с сервером: ' + (err.message || ''));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto">
      <div className="bg-gym-900 border border-gym-800 rounded-3xl p-4 max-w-sm w-full space-y-3.5 shadow-2xl animate-in zoom-in-95 my-auto max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-2 border-b border-gym-800">
          <div>
            <h3 className="text-sm font-black text-white">Внести прошедшую тренировку</h3>
            <p className="text-[10px] text-slate-400">Сохранится в историю и аналитику навсегда</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-base">✕</button>
        </div>

        {/* Quick Paste from Telegram Button */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleQuickPasteClick}
            className="text-[11px] font-bold text-sky-400 hover:text-sky-300 flex items-center space-x-1"
          >
            <span>📋</span>
            <span>{showPasteBox ? 'Скрыть поле' : 'Вставить отчет из Telegram в 1 клик'}</span>
          </button>
          <button
            type="button"
            onClick={addRow}
            className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-lg active:scale-95 transition"
          >
            + Упражнение
          </button>
        </div>

        {/* Expandable paste area */}
        {showPasteBox && (
          <div className="bg-gym-950 p-3 rounded-2xl border border-gym-800 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] text-slate-400 block font-medium">Вставьте текст отчета из бота:</label>
              {typeof navigator !== 'undefined' && navigator.clipboard && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const t = await navigator.clipboard.readText();
                      if (t) {
                        setPasteText(t);
                        const parsed = parseTelegramWorkoutReport(t);
                        applyReportData(parsed);
                      }
                    } catch (e) {}
                  }}
                  className="text-[10px] text-sky-400 hover:text-sky-300 font-bold"
                >
                  📋 Из буфера
                </button>
              )}
            </div>
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="🎯 День 2: Pull...&#10;📅 1 октября, 17:30...&#10;• Подтягивания: 3 подход. (макс. 20.0 кг × 7)"
              className="w-full bg-gym-900 border border-gym-800 rounded-xl p-2 text-[11px] text-white font-mono placeholder-slate-600 focus:outline-none focus:border-sky-400"
            />
            <button
              type="button"
              onClick={handleParseTelegramReport}
              className="w-full py-2 bg-sky-500 hover:bg-sky-400 text-gym-950 font-black text-xs rounded-xl shadow active:scale-95 transition"
            >
              ⚡ Распознать дату, день и упражнения
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <datalist id="past-workout-exercises-datalist">
            {exercises.map(ex => (
              <option key={ex.id} value={ex.name} />
            ))}
          </datalist>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="text-[10px] font-bold text-slate-400 block mb-1">Дата</label>
              <input
                type="date"
                required
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full bg-gym-950 border border-gym-800 text-white rounded-xl px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-400 block mb-1">Название / День</label>
              <input
                type="text"
                required
                value={title}
                onChange={e => setTitle(e.target.value)}
                className="w-full bg-gym-950 border border-gym-800 text-white rounded-xl px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1 max-h-[46vh] overflow-y-auto pr-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Упражнения ({rows.length})</span>
            </div>

            {rows.map((r, i) => (
              <div key={i} className="bg-gym-950 border border-gym-800/80 rounded-2xl p-2.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-1">
                  <input
                    type="text"
                    required
                    list="past-workout-exercises-datalist"
                    value={r.exercise_name}
                    placeholder="Название упражнения"
                    onChange={e => updateRow(i, 'exercise_name', e.target.value)}
                    className="flex-1 bg-gym-900 border border-gym-800 text-white rounded-lg px-2 py-1 text-xs font-bold focus:outline-none focus:border-emerald-500"
                  />
                  {rows.length > 1 && (
                    <button type="button" onClick={() => removeRow(i)} className="text-rose-400 text-xs px-1.5 py-1 hover:text-rose-300">✕</button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-center font-mono">
                  <div className="bg-gym-900 rounded-xl p-1 border border-gym-800">
                    <span className="text-[8px] text-slate-500 uppercase block">Подходов</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={r.sets_count}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => e.target.select()}
                      onChange={e => updateRow(i, 'sets_count', cleanNumericInput(e.target.value, false))}
                      className="w-full bg-transparent text-center font-black text-white text-xs"
                    />
                  </div>
                  <div className="bg-gym-900 rounded-xl p-1 border border-gym-800">
                    <span className="text-[8px] text-slate-500 uppercase block">Вес (кг)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={r.weight}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => e.target.select()}
                      onChange={e => updateRow(i, 'weight', cleanNumericInput(e.target.value, true))}
                      className="w-full bg-transparent text-center font-black text-white text-xs"
                    />
                  </div>
                  <div className="bg-gym-900 rounded-xl p-1 border border-gym-800">
                    <span className="text-[8px] text-slate-500 uppercase block">Повторов</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={r.reps}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => e.target.select()}
                      onChange={e => updateRow(i, 'reps', cleanNumericInput(e.target.value, false))}
                      className="w-full bg-transparent text-center font-black text-white text-xs"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex space-x-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 bg-gym-800 text-slate-300 font-bold text-xs rounded-xl"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 py-2.5 bg-emerald-500 text-gym-950 font-black text-xs rounded-xl shadow-md active:scale-95 transition"
            >
              {isSubmitting ? 'Сохранение...' : 'Сохранить'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ==========================================
// ➕ MODAL TO RESTORE / ADD SETS TO EXISTING WORKOUT
// ==========================================
function AddSetsToWorkoutModal({ workout, isOpen, onClose, exercises = [], onSaved }) {
  if (!isOpen || !workout) return null;

  // Determine initial template exercises based on workout title / notes
  const initialRows = useMemo(() => {
    const titleLower = (workout.title || '').toLowerCase();
    const notesLower = (workout.notes || '').toLowerCase();

    if (titleLower.includes('pull') || notesLower.includes('day_type:pull') || titleLower.includes('тяни')) {
      return [
        { exercise_name: 'Подтягивания (турник / резина)', weight: 0, reps: 8, sets_count: 3 },
        { exercise_name: 'Тяга штанги в наклоне', weight: 50, reps: 10, sets_count: 3 },
        { exercise_name: 'Тяга гантели в наклоне одной рукой', weight: 20, reps: 10, sets_count: 3 },
        { exercise_name: 'Peck-Deck на заднюю дельту', weight: 35, reps: 12, sets_count: 3 },
        { exercise_name: 'Сгибания рук с EZ-грифом на бицепс стоя', weight: 25, reps: 10, sets_count: 3 },
        { exercise_name: 'Молотки с гантелями', weight: 14, reps: 10, sets_count: 3 },
        { exercise_name: 'Гиперэкстензия', weight: 0, reps: 15, sets_count: 3 }
      ];
    }
    if (titleLower.includes('legs') || notesLower.includes('day_type:legs') || titleLower.includes('ноги')) {
      return [
        { exercise_name: 'Приседания со штангой', weight: 70, reps: 10, sets_count: 4 },
        { exercise_name: 'Жим ногами в тренажере', weight: 120, reps: 12, sets_count: 3 },
        { exercise_name: 'Румынская тяга с гантелями', weight: 22, reps: 10, sets_count: 3 },
        { exercise_name: 'Сгибания ног лежа', weight: 40, reps: 12, sets_count: 3 },
        { exercise_name: 'Подъем на носки стоя', weight: 60, reps: 15, sets_count: 4 },
        { exercise_name: 'Скручивания на пресс', weight: 0, reps: 20, sets_count: 3 }
      ];
    }
    // Default push
    return [
      { exercise_name: 'Жим гантелей на горизонтальной скамье', weight: 20, reps: 8, sets_count: 4 },
      { exercise_name: 'Жим гантелей на наклонной скамье (30°)', weight: 18, reps: 8, sets_count: 3 },
      { exercise_name: 'Жим гантелей сидя на плечи', weight: 14, reps: 8, sets_count: 4 },
      { exercise_name: 'Тяга штанги к подбородку широким хватом', weight: 30, reps: 12, sets_count: 3 },
      { exercise_name: 'Французский жим со штангой лежа', weight: 20, reps: 10, sets_count: 3 }
    ];
  }, [workout]);

  const [rows, setRows] = useState(initialRows);
  const [pasteText, setPasteText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const applyParsedExercises = (parsedList) => {
    if (parsedList && parsedList.length > 0) {
      setRows(parsedList);
      setShowPasteBox(false);
      triggerHaptic('success');
      return true;
    }
    return false;
  };

  // Fast parser for Telegram report text
  const handleParseTelegramReport = () => {
    if (!pasteText.trim()) return;
    const parsed = parseTelegramWorkoutReport(pasteText);
    if (!applyParsedExercises(parsed.exercises)) {
      alert('Не удалось распознать упражнения из текста. Убедитесь, что скопирован отчет с упражнениями или заполните данные вручную.');
    }
  };

  const handleQuickPasteClick = async () => {
    let clipboardText = '';
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
        clipboardText = await navigator.clipboard.readText();
      }
    } catch (e) {
      console.log('Clipboard read note:', e);
    }

    if (clipboardText && clipboardText.trim()) {
      const parsed = parseTelegramWorkoutReport(clipboardText);
      if (applyParsedExercises(parsed.exercises)) {
        return;
      }
      setPasteText(clipboardText);
      setShowPasteBox(true);
      return;
    }

    setShowPasteBox(prev => !prev);
  };

  const addRow = () => {
    setRows(prev => [...prev, { exercise_name: exercises[0]?.name || 'Упражнение', weight: 20, reps: 10, sets_count: 3 }]);
  };

  const updateRow = (idx, field, val) => {
    setRows(prev => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], [field]: val };
      return copy;
    });
  };

  const removeRow = (idx) => {
    setRows(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const flatSets = [];
      rows.forEach(r => {
        const count = Math.max(1, parseInt(r.sets_count, 10) || 1);
        for (let i = 1; i <= count; i++) {
          flatSets.push({
            exercise_name: r.exercise_name,
            weight: parseFloat(r.weight) || 0,
            reps: parseInt(r.reps, 10) || 10,
            set_type: 'normal',
            set_number: i
          });
        }
      });

      const totalVol = flatSets.reduce((sum, s) => sum + (s.weight * s.reps), 0);
      const updatedWorkout = {
        ...workout,
        id: workout.id || ('w_' + (workout.start_time ? workout.start_time.replace(/\D/g, '') : Date.now())),
        total_sets: flatSets.length,
        total_volume: totalVol,
        sets: flatSets
      };

      // 1. Send sync to server
      const apiPayload = {
        ...updatedWorkout,
        id: (typeof updatedWorkout.id === 'number' && updatedWorkout.id > 0) ? updatedWorkout.id : null
      };
      const res = await fetch('/api/workouts/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workouts: [apiPayload] })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        console.error('Save sets error:', res.status, errData);
        alert('Ошибка при сохранении подходов: ' + (errData.detail || res.statusText || 'Сервер отклонил запрос'));
        return;
      }

      // 2. Persist in local storage
      try {
        const uId = getTelegramUser().id;
        const uKey = 'gym_tracker_full_workouts_' + uId;
        const stored = JSON.parse(localStorage.getItem(uKey) || '[]');
        const updated = [updatedWorkout, ...stored.filter(w => w.start_time !== workout.start_time)];
        localStorage.setItem(uKey, JSON.stringify(updated));
        localStorage.setItem('gym_tracker_full_workouts_backup', JSON.stringify(updated));
        localStorage.setItem('gym_tracker_history_' + uId, JSON.stringify(updated));
      } catch (e) {}

      triggerHaptic('success');
      if (typeof onSaved === 'function') onSaved(updatedWorkout);
      onClose();
    } catch (err) {
      alert('Ошибка при сохранении подходов: ' + (err.message || ''));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto">
      <div className="bg-gym-900 border border-gym-800 rounded-3xl p-4 max-w-sm w-full space-y-3.5 shadow-2xl animate-in zoom-in-95 my-auto max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-2 border-b border-gym-800">
          <div>
            <h3 className="text-sm font-black text-white">Восстановить подходы</h3>
            <p className="text-[10px] text-slate-400 font-mono">{workout.title} ({formatDate(workout.start_time)})</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-base">✕</button>
        </div>

        {/* Option to toggle paste box */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleQuickPasteClick}
            className="text-[11px] font-bold text-sky-400 hover:text-sky-300 flex items-center space-x-1"
          >
            <span>📋</span>
            <span>{showPasteBox ? 'Скрыть поле' : 'Вставить отчет из Telegram в 1 клик'}</span>
          </button>
          <button
            type="button"
            onClick={addRow}
            className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-lg active:scale-95 transition"
          >
            + Упражнение
          </button>
        </div>

        {showPasteBox && (
          <div className="bg-gym-950 p-3 rounded-2xl border border-gym-800 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] text-slate-400 block font-medium">Вставьте текст сообщения отчета из бота:</label>
              {typeof navigator !== 'undefined' && navigator.clipboard && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const t = await navigator.clipboard.readText();
                      if (t) {
                        setPasteText(t);
                        const parsed = parseTelegramWorkoutReport(t);
                        if (parsed.exercises && parsed.exercises.length > 0) applyParsedExercises(parsed.exercises);
                      }
                    } catch (e) {}
                  }}
                  className="text-[10px] text-sky-400 hover:text-sky-300 font-bold"
                >
                  📋 Вставить из буфера
                </button>
              )}
            </div>
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="📋 Выполненные упражнения:&#10;• Приседания со штангой на плечах: 5 подход. (макс. 100.0 кг × 10)&#10;• Румынская тяга: 4 подход. (макс. 80.0 кг × 10)"
              className="w-full bg-gym-900 border border-gym-800 rounded-xl p-2 text-[11px] text-white font-mono placeholder-slate-600 focus:outline-none focus:border-sky-400"
            />
            <button
              type="button"
              onClick={handleParseTelegramReport}
              className="w-full py-2 bg-sky-500 hover:bg-sky-400 text-gym-950 font-black text-xs rounded-xl shadow active:scale-95 transition"
            >
              ⚡ Распознать и заполнить таблицу
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-2 max-h-[46vh] overflow-y-auto pr-1">
            {rows.map((r, i) => (
              <div key={i} className="bg-gym-950 border border-gym-800/80 rounded-2xl p-2.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-1">
                  <input
                    type="text"
                    required
                    value={r.exercise_name}
                    onChange={e => updateRow(i, 'exercise_name', e.target.value)}
                    className="flex-1 bg-gym-900 border border-gym-800 text-white rounded-lg px-2 py-1 text-xs font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => removeRow(i)}
                    className="text-slate-500 hover:text-rose-400 text-xs px-1.5 py-1"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                  <div className="bg-gym-900 rounded-xl p-1 border border-gym-800">
                    <span className="text-[8px] text-slate-500 uppercase block">Подходов</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={r.sets_count}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => e.target.select()}
                      onChange={e => updateRow(i, 'sets_count', cleanNumericInput(e.target.value, false))}
                      className="w-full bg-transparent text-center font-black text-white text-xs"
                    />
                  </div>

                  <div className="bg-gym-900 rounded-xl p-1 border border-gym-800">
                    <span className="text-[8px] text-slate-500 uppercase block">Вес (кг)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={r.weight}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => e.target.select()}
                      onChange={e => updateRow(i, 'weight', cleanNumericInput(e.target.value, true))}
                      className="w-full bg-transparent text-center font-black text-emerald-400 text-xs"
                    />
                  </div>

                  <div className="bg-gym-900 rounded-xl p-1 border border-gym-800">
                    <span className="text-[8px] text-slate-500 uppercase block">Повторов</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={r.reps}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => e.target.select()}
                      onChange={e => updateRow(i, 'reps', cleanNumericInput(e.target.value, false))}
                      className="w-full bg-transparent text-center font-black text-white text-xs"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex space-x-2 pt-2 border-t border-gym-800">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 bg-gym-800 text-slate-300 font-bold text-xs rounded-xl"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 py-2.5 bg-emerald-500 text-gym-950 font-black text-xs rounded-xl shadow-md active:scale-95 transition"
            >
              {isSubmitting ? 'Сохранение...' : 'Сохранить подходы'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ==========================================
// 🗑️ DELETE WORKOUT CONFIRMATION MODAL
// ==========================================
function DeleteWorkoutModal({ workout, isOpen, onClose, onDeleted }) {
  const [isDeleting, setIsDeleting] = useState(false);

  if (!isOpen || !workout) return null;

  const workoutDate = formatDate(workout.start_time);
  const workoutTime = parseSafeDate(workout.start_time)?.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) || '';

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const numericId = (typeof workout.id === 'number' && workout.id > 0)
        ? workout.id
        : (typeof workout.id === 'string' && /^\d+$/.test(workout.id) ? parseInt(workout.id, 10) : null);

      if (numericId) {
        await fetch(`/api/workouts/${numericId}`, { method: 'DELETE' }).catch(() => {});
      }

      // Purge from localStorage
      try {
        const uId = getTelegramUser().id;
        const uKey = 'gym_tracker_full_workouts_' + uId;
        const raw = localStorage.getItem(uKey) || localStorage.getItem('gym_tracker_full_workouts_backup') || '[]';
        const list = JSON.parse(raw);
        const filtered = list.filter(w => (workout.id && w.id === workout.id) ? false : (w.start_time !== workout.start_time));
        localStorage.setItem(uKey, JSON.stringify(filtered));
        localStorage.setItem('gym_tracker_full_workouts_backup', JSON.stringify(filtered));
        localStorage.setItem('gym_tracker_history_' + uId, JSON.stringify(filtered));
      } catch (e) {}

      triggerHaptic('success');
      if (typeof onDeleted === 'function') onDeleted(workout.id || workout.start_time);
      onClose();
    } catch (err) {
      alert('Ошибка при удалении');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div 
        className="w-full max-w-sm bg-gym-900 border border-gym-700/80 rounded-3xl p-5 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center space-x-3">
          <div className="w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-xl shrink-0">
            🗑️
          </div>
          <div>
            <h3 className="text-base font-black text-white">Удалить тренировку?</h3>
            <p className="text-xs text-slate-400">Это действие нельзя отменить</p>
          </div>
        </div>

        <div className="bg-gym-950 p-3.5 rounded-2xl border border-gym-800 space-y-1.5 text-xs font-mono">
          <div className="font-extrabold text-white text-sm font-sans">{workout.title}</div>
          <div className="text-slate-400">
            📅 {workoutDate} • {workoutTime}
          </div>
          <div className="text-slate-400 flex items-center space-x-3 pt-1 border-t border-gym-800/80">
            <span>Подходов: <strong className="text-white">{workout.total_sets || 0}</strong></span>
            <span>Тоннаж: <strong className="text-emerald-400">{Math.round(workout.total_volume || 0).toLocaleString('ru-RU')} кг</strong></span>
          </div>
        </div>

        <p className="text-[11px] text-rose-300/90 leading-relaxed">
          Тренировка будет навсегда удалена из базы данных, истории и исключена из подсчета стрика и общего тоннажа.
        </p>

        <div className="flex space-x-2 pt-1">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            className="flex-1 py-2.5 bg-gym-800 hover:bg-gym-700 text-slate-300 font-bold text-xs rounded-xl active:scale-95 transition cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={handleDelete}
            className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-black text-xs rounded-xl shadow-lg shadow-rose-600/30 active:scale-95 transition cursor-pointer"
          >
            {isDeleting ? 'Удаление...' : 'Да, удалить'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 🥗 NUTRITION HISTORY TAB COMPONENT
// ==========================================
function NutritionHistoryTab() {
  const u = getTelegramUser();
  const uId = u?.id || 'default';

  const [historyData, setHistoryData] = useState(() => {
    const stored = getStoredNutritionMeals(uId);
    if (stored.length > 0) {
      return {
        targets: null,
        days: groupMealsIntoDays(stored),
        total_logged_meals: stored.length
      };
    }
    return { targets: null, days: [], total_logged_meals: 0 };
  });
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [collapsedDays, setCollapsedDays] = useState({});
  const [showAddMealModal, setShowAddMealModal] = useState(false);
  const [editingMeal, setEditingMeal] = useState(null);

  const handleUpdateMeal = async (updatedData) => {
    try {
      const curUser = getTelegramUser();
      const curUserId = curUser?.id || 'default';
      
      const res = await fetch(`/api/nutrition/meals/${updatedData.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-user-id': curUserId
        },
        body: JSON.stringify(updatedData)
      });
      let saved = updatedData;
      if (res.ok) {
        const fromServer = await res.json();
        if (fromServer && fromServer.id) saved = fromServer;
      }
      
      const localMeals = getStoredNutritionMeals(curUserId);
      const updatedLocal = localMeals.map(m => String(m.id) === String(saved.id) ? saved : m);
      saveStoredNutritionMeals(curUserId, updatedLocal);

      setHistoryData(prev => ({
        ...prev,
        days: groupMealsIntoDays(updatedLocal)
      }));
    } catch (e) {
      alert('Ошибка при обновлении блюда: ' + (e.message || ''));
    }
  };

  const handleQuickAddPortion = async (meal) => {
    triggerHaptic('light');
    const baseG = parseFloat(meal.portion_grams) || 100;
    const currentG = parseFloat(meal.portion_grams) || 100;
    const newG = currentG + (baseG > 0 ? baseG : 100);
    const mult = currentG > 0 ? newG / currentG : 2;

    const updatedData = {
      id: meal.id,
      meal_name: meal.meal_name,
      portion_grams: newG,
      calories: Math.round((parseFloat(meal.calories) || 0) * mult),
      protein: Math.round((parseFloat(meal.protein) || 0) * mult * 10) / 10,
      fat: Math.round((parseFloat(meal.fat) || 0) * mult * 10) / 10,
      carbs: Math.round((parseFloat(meal.carbs) || 0) * mult * 10) / 10,
      ingredients: meal.ingredients || []
    };
    await handleUpdateMeal(updatedData);
  };

  const fetchHistory = async () => {
    try {
      setLoading(true);
      const curUser = getTelegramUser();
      const curUserId = curUser?.id || 'default';
      const localMeals = getStoredNutritionMeals(curUserId);

      const res = await fetch('/api/nutrition/history?days_limit=45', {
        headers: {
          'x-telegram-user-id': curUserId
        }
      });
      if (res.ok) {
        const data = await res.json();
        const serverDays = data.days || [];
        const serverMeals = [];
        serverDays.forEach(d => {
          (d.meals || []).forEach(m => serverMeals.push(m));
        });

        // Check if client has local meals missing on server (e.g. after a Render redeploy!)
        const missingOnServer = localMeals.filter(lm => {
          return !serverMeals.some(sm => {
            if (sm.id && lm.id && String(sm.id) === String(lm.id)) return true;
            return sm.date === lm.date && 
                   String(sm.meal_name).trim().toLowerCase() === String(lm.meal_name).trim().toLowerCase() && 
                   Math.round(sm.calories) === Math.round(lm.calories);
          });
        });

        if (missingOnServer.length > 0) {
          console.log(`[Nutrition] 🔄 Restoring ${missingOnServer.length} meals to server after redeploy...`);
          try {
            const syncRes = await fetch('/api/nutrition/sync', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-telegram-user-id': curUserId
              },
              body: JSON.stringify({ meals: localMeals })
            });
            if (syncRes.ok) {
              const syncData = await syncRes.json();
              setHistoryData(syncData);
              if (Array.isArray(syncData.all_meals)) {
                saveStoredNutritionMeals(curUserId, syncData.all_meals);
              }
              return;
            }
          } catch (syncErr) {
            console.warn('[Nutrition] Sync back warning:', syncErr);
          }
        }

        // If server had all or more, merge into local storage
        const mergedMeals = [...serverMeals];
        localMeals.forEach(lm => {
          if (!mergedMeals.some(mm => mm.id === lm.id || (mm.date === lm.date && String(mm.meal_name).trim().toLowerCase() === String(lm.meal_name).trim().toLowerCase() && Math.round(mm.calories) === Math.round(lm.calories)))) {
            mergedMeals.push(lm);
          }
        });
        saveStoredNutritionMeals(curUserId, mergedMeals);

        setHistoryData({
          targets: data.targets,
          days: groupMealsIntoDays(mergedMeals),
          total_logged_meals: mergedMeals.length
        });
      } else {
        if (localMeals.length > 0) {
          setHistoryData(prev => ({
            ...prev,
            days: groupMealsIntoDays(localMeals),
            total_logged_meals: localMeals.length
          }));
        }
      }
    } catch (e) {
      console.error('Failed to load nutrition history', e);
      const localMeals = getStoredNutritionMeals(uId);
      if (localMeals.length > 0) {
        setHistoryData(prev => ({
          ...prev,
          days: groupMealsIntoDays(localMeals),
          total_logged_meals: localMeals.length
        }));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const toggleDayCollapse = (dateStr) => {
    triggerHaptic('light');
    setCollapsedDays(prev => ({ ...prev, [dateStr]: !prev[dateStr] }));
  };

  const handleDeleteMeal = async (mealId) => {
    if (!confirm('Удалить этот прием пищи из истории?')) return;
    try {
      setDeletingId(mealId);
      triggerHaptic('warning');
      const curUser = getTelegramUser();
      const curUserId = curUser?.id || 'default';
      
      // Immediately remove from localStorage
      const localMeals = getStoredNutritionMeals(curUserId);
      const updatedLocal = localMeals.filter(m => String(m.id) !== String(mealId));
      saveStoredNutritionMeals(curUserId, updatedLocal);

      // Optimistically update UI
      setHistoryData(prev => ({
        ...prev,
        days: groupMealsIntoDays(updatedLocal),
        total_logged_meals: updatedLocal.length
      }));

      await fetch(`/api/nutrition/meals/${mealId}`, {
        method: 'DELETE',
        headers: {
          'x-telegram-user-id': curUserId
        }
      }).catch(() => {});
    } catch (e) {
      alert('Ошибка при удалении');
    } finally {
      setDeletingId(null);
    }
  };

  const formatDayTitle = (dateStr) => {
    const d = parseSafeDate(dateStr);
    if (!d) return dateStr;
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const yest = new Date(now);
    yest.setDate(yest.getDate() - 1);
    const yestStr = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`;

    if (dateStr === todayStr) return `Сегодня, ${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`;
    if (dateStr === yestStr) return `Вчера, ${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`;
    return d.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' });
  };

  const targets = historyData?.targets;
  const days = historyData?.days || [];

  return (
    <div className="space-y-4">
      {/* 1. Daily Target Banner */}
      {targets && (
        <div className="bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-3xl p-4 shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-xl">
                🥗
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="text-base font-black text-slate-800 dark:text-white tracking-tight">Дневной план</span>
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                    Цель
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Всего записано: <strong className="text-slate-800 dark:text-white">{historyData.total_logged_meals || 0}</strong> блюд
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => { triggerHaptic('light'); setShowAddMealModal(true); }}
                className="bg-emerald-500 hover:bg-emerald-400 text-gym-950 font-black text-xs px-3 py-1.5 rounded-xl flex items-center space-x-1.5 shadow-md shadow-emerald-500/20 active:scale-95 transition cursor-pointer"
              >
                <span>✍️</span>
                <span>Записать еду</span>
              </button>
              <button
                type="button"
                onClick={fetchHistory}
                className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-white bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] px-2.5 py-1.5 rounded-xl active:scale-95 transition cursor-pointer"
                title="Обновить историю"
              >
                ↻
              </button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 pt-1 font-mono text-center">
            <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-2.5">
              <span className="text-[9px] text-slate-400 dark:text-zinc-500 block uppercase font-bold tracking-wider">Ккал</span>
              <span className="text-sm font-black text-amber-500">{targets.target_calories}</span>
            </div>
            <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-2.5">
              <span className="text-[9px] text-zinc-500 block uppercase font-bold tracking-wider">Белки</span>
              <span className="text-sm font-black text-emerald-400">{targets.target_protein}г</span>
            </div>
            <div className="bg-[#121316] border border-white/5 rounded-2xl p-2.5">
              <span className="text-[9px] text-zinc-500 block uppercase font-bold tracking-wider">Жиры</span>
              <span className="text-sm font-black text-sky-400">{targets.target_fat}г</span>
            </div>
            <div className="bg-[#121316] border border-white/5 rounded-2xl p-2.5">
              <span className="text-[9px] text-zinc-500 block uppercase font-bold tracking-wider">Углев.</span>
              <span className="text-sm font-black text-purple-400">{targets.target_carbs}г</span>
            </div>
          </div>
        </div>
      )}

      {/* Loading state */}
      {loading && days.length === 0 && (
        <div className="bg-[#18191d] border border-white/10 rounded-3xl p-8 text-center space-y-3">
          <div className="animate-spin text-2xl inline-block">⏳</div>
          <p className="text-xs text-zinc-400 font-mono">Загрузка истории питания...</p>
        </div>
      )}

      {/* Empty state */}
      {!loading && days.length === 0 && (
        <div className="bg-[#18191d] border border-white/10 rounded-3xl p-8 text-center space-y-3 shadow-xl">
          <div className="text-3xl">🥗</div>
          <h3 className="text-sm font-black text-white">История питания пуста</h3>
          <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">
            Записывайте приемы пищи вручную или сканируйте по фото — они появятся здесь с подсчетом калорий и БЖУ по дням.
          </p>
          <div className="flex items-center justify-center space-x-2 mt-3">
            <button
              type="button"
              onClick={() => { triggerHaptic('light'); setShowAddMealModal(true); }}
              className="inline-flex items-center space-x-1.5 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-gym-950 font-black text-xs shadow-md shadow-emerald-500/20 active:scale-95 transition cursor-pointer"
            >
              <span>✍️</span>
              <span>Записать прием пищи</span>
            </button>
            <button
              type="button"
              onClick={fetchHistory}
              className="inline-flex items-center space-x-1.5 px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-400 hover:text-white font-bold text-xs active:scale-95 transition cursor-pointer"
            >
              <span>↻</span>
              <span>Обновить</span>
            </button>
          </div>
        </div>
      )}

      {/* 2. Grouped days list */}
      {days.map((day) => {
        const isCollapsed = !!collapsedDays[day.date];
        const calPercent = targets?.target_calories > 0 
          ? Math.min(150, Math.round((day.calories / targets.target_calories) * 100))
          : 0;

        return (
          <div key={day.date} className="bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-3xl overflow-hidden shadow-xl">
            {/* Day Header */}
            <div 
              onClick={() => toggleDayCollapse(day.date)}
              className="p-4 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition flex items-center justify-between select-none"
            >
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <span className="text-sm font-black text-slate-800 dark:text-white capitalize">{formatDayTitle(day.date)}</span>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-zinc-400 bg-black/5 dark:bg-white/5 px-2 py-0.5 rounded-full">
                    {day.meals.length} {day.meals.length === 1 ? 'прием' : (day.meals.length > 1 && day.meals.length < 5 ? 'приема' : 'приемов')}
                  </span>
                </div>

                {/* Macro pills */}
                <div className="flex items-center space-x-2 font-mono text-xs pt-0.5">
                  <span className="font-black text-amber-500">🔥 {Math.round(day.calories)} ккал</span>
                  <span className="text-slate-300 dark:text-zinc-600">•</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">Б: {Math.round(day.protein)}г</span>
                  <span className="text-sky-600 dark:text-sky-400 font-bold">Ж: {Math.round(day.fat)}г</span>
                  <span className="text-purple-600 dark:text-purple-400 font-bold">У: {Math.round(day.carbs)}г</span>
                </div>
              </div>

              <div className="flex items-center space-x-2 text-slate-500 dark:text-zinc-400 text-xs">
                {targets?.target_calories > 0 && (
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg ${
                    calPercent >= 85 && calPercent <= 110 ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-black/5 dark:bg-white/5 text-slate-600 dark:text-zinc-400'
                  }`}>
                    {calPercent}% цели
                  </span>
                )}
                <span className="text-xs transition-transform duration-200" style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}>
                  ▼
                </span>
              </div>
            </div>

            {/* Target Progress Bar */}
            {targets?.target_calories > 0 && (
              <div className="w-full bg-[var(--neu-inset-bg)] h-1.5 overflow-hidden">
                <div 
                  className={`h-full transition-all duration-300 ${
                    calPercent > 105 ? 'bg-amber-500' : calPercent >= 80 ? 'bg-emerald-500' : 'bg-[#fc4c02]'
                  }`}
                  style={{ width: `${Math.min(100, calPercent)}%` }}
                />
              </div>
            )}

            {/* Meals inside Day (Photos are completely omitted!) */}
            {!isCollapsed && (
              <div className="divide-y divide-black/[0.04] dark:divide-white/[0.04] p-3 space-y-2">
                {day.meals.map((meal) => {
                  const timeStr = meal.created_at ? parseSafeDate(meal.created_at)?.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
                  return (
                    <div 
                      key={meal.id} 
                      className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-3 flex items-center justify-between hover:border-[var(--neu-border)] transition"
                    >
                      <div className="space-y-1.5 pr-2 min-w-0">
                        <div className="flex items-center space-x-2">
                          {timeStr && <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">{timeStr}</span>}
                          <span className="text-xs font-bold text-slate-800 dark:text-white truncate">{meal.meal_name}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                          <span className="text-slate-600 dark:text-zinc-400 bg-black/5 dark:bg-white/5 px-2 py-0.5 rounded-lg font-sans">
                            {meal.portion_grams || 100} г
                          </span>
                          <span className="text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-lg font-bold">
                            🔥 {Math.round(meal.calories)} ккал
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-lg">
                            Б: {meal.protein}г
                          </span>
                          <span className="text-sky-600 dark:text-sky-400 bg-sky-500/10 border border-sky-500/20 px-2 py-0.5 rounded-lg">
                            Ж: {meal.fat}г
                          </span>
                          <span className="text-purple-600 dark:text-purple-400 bg-purple-500/10 border border-purple-500/20 px-2 py-0.5 rounded-lg">
                            У: {meal.carbs}г
                          </span>
                        </div>
                        {Array.isArray(meal.ingredients) && meal.ingredients.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {meal.ingredients.map((ing, iIdx) => {
                              const title = typeof ing === 'string' ? ing : ing?.name;
                              if (!title) return null;
                              return (
                                <span key={iIdx} className="text-[9.5px] bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-zinc-300 px-2 py-0.5 rounded-md font-sans">
                                  {title}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Action buttons: +1 portion, Edit, Delete */}
                      <div className="flex items-center space-x-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleQuickAddPortion(meal)}
                          className="px-2 py-1 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-black active:scale-90 transition cursor-pointer"
                          title="Добавить еще одну такую же порцию"
                        >
                          +1 порц.
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMeal(meal)}
                          className="w-8 h-8 rounded-xl bg-[var(--neu-surface)] hover:bg-slate-200 dark:hover:bg-white/10 border border-[var(--neu-border-subtle)] text-slate-700 dark:text-zinc-300 flex items-center justify-center text-xs active:scale-90 transition cursor-pointer"
                          title="Редактировать граммы, КБЖУ или состав"
                        >
                          ✏️
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === meal.id}
                          onClick={() => handleDeleteMeal(meal.id)}
                          className="w-8 h-8 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-rose-500 flex items-center justify-center shrink-0 active:scale-90 transition cursor-pointer"
                          title="Удалить этот прием пищи"
                        >
                          {deletingId === meal.id ? '…' : '🗑️'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {showAddMealModal && (
        <FoodPhotoAnalysisModal
          isOpen={showAddMealModal}
          onClose={() => setShowAddMealModal(false)}
          initialTab="manual"
          onMealLogged={fetchHistory}
        />
      )}

      {/* Edit Meal Modal for editing grams, KBJU, composition */}
      {editingMeal && (
        <EditMealModal
          meal={editingMeal}
          isOpen={!!editingMeal}
          onClose={() => setEditingMeal(null)}
          onSave={handleUpdateMeal}
          onDelete={handleDeleteMeal}
        />
      )}
    </div>
  );
}

// ==========================================
// 📜 HISTORY SCREEN
// ==========================================
function HistoryScreen({ workouts = [], exercises = [], onRefresh }) {
  const [historySubTab, setHistorySubTab] = useState('workouts'); // 'workouts' | 'nutrition'
  const [selectedDate, setSelectedDate] = useState(null); // 'YYYY-MM-DD'
  const [viewDate, setViewDate] = useState(new Date());
  const [expandedWorkoutId, setExpandedWorkoutId] = useState(null);
  const [workoutDetailsCache, setWorkoutDetailsCache] = useState({});
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [showAddPastModal, setShowAddPastModal] = useState(false);
  const [editingWorkoutForSets, setEditingWorkoutForSets] = useState(null);
  const [editingSet, setEditingSet] = useState(null);
  const [workoutToDelete, setWorkoutToDelete] = useState(null);

  // Group workouts by 'YYYY-MM-DD'
  const workoutsByDate = useMemo(() => {
    const map = {};
    workouts.forEach((w) => {
      if (!w.start_time) return;
      const d = parseSafeDate(w.start_time);
      if (!d) return;
      const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!map[dateKey]) map[dateKey] = [];
      map[dateKey].push(w);
    });
    return map;
  }, [workouts]);

  // Streak & monthly stats calculation
  const stats = useMemo(() => {
    if (!workouts || workouts.length === 0) {
      return { streakWeeks: 0, streakWorkouts: 0, monthCount: 0, monthVolume: 0, avgSets: 0 };
    }

    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();

    // 1. Current month workouts
    const thisMonthList = workouts.filter((w) => {
      const d = parseSafeDate(w.start_time);
      if (!d) return false;
      return d.getFullYear() === curYear && d.getMonth() === curMonth;
    });

    const monthCount = thisMonthList.length;
    const monthVolume = thisMonthList.reduce((sum, w) => {
      const v = (w.total_volume && w.total_volume > 0)
        ? w.total_volume
        : (Array.isArray(w.sets) ? w.sets.reduce((s, set) => s + ((parseFloat(set.weight) || 0) * (parseInt(set.reps, 10) || 0)), 0) : 0);
      return sum + v;
    }, 0);

    const avgSets = workouts.length > 0 
      ? Math.round(workouts.reduce((sum, w) => {
          const s = (w.total_sets && w.total_sets > 0)
            ? w.total_sets
            : (Array.isArray(w.sets) ? w.sets.length : 0);
          return sum + s;
        }, 0) / workouts.length) 
      : 0;

    // 2. Active weeks collection
    const activeWeeks = new Set();
    workouts.forEach((w) => {
      const k = getISOWeekKey(w.start_time);
      if (k) activeWeeks.add(k);
    });

    // 3. Weekly streak calculation
    let streakWeeks = 0;
    const currentWeekKey = getISOWeekKey(now);
    const prevWeekKey = getISOWeekKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7));

    let checkDate = null;
    if (activeWeeks.has(currentWeekKey)) {
      checkDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (activeWeeks.has(prevWeekKey)) {
      checkDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
    }

    if (checkDate) {
      while (true) {
        const key = getISOWeekKey(checkDate);
        if (activeWeeks.has(key)) {
          streakWeeks++;
          checkDate.setDate(checkDate.getDate() - 7);
        } else {
          break;
        }
        if (streakWeeks > 52) break;
      }
    }

    // 4. Consecutive workouts streak calculation (session-by-session)
    const validWorkouts = workouts
      .map(w => ({ ...w, _parsedDate: parseSafeDate(w.start_time) }))
      .filter(w => w._parsedDate !== null)
      .sort((a, b) => b._parsedDate.getTime() - a._parsedDate.getTime());

    let streakWorkouts = 0;
    if (validWorkouts.length > 0) {
      const lastWorkout = validWorkouts[0];
      const msSinceLast = now.getTime() - lastWorkout._parsedDate.getTime();
      const daysSinceLast = msSinceLast / (1000 * 60 * 60 * 24);

      if (daysSinceLast <= 8.5) {
        streakWorkouts = 1;
        for (let i = 1; i < validWorkouts.length; i++) {
          const prevW = validWorkouts[i - 1];
          const currW = validWorkouts[i];
          const gapDays = (prevW._parsedDate.getTime() - currW._parsedDate.getTime()) / (1000 * 60 * 60 * 24);
          if (gapDays <= 8.5) {
            streakWorkouts++;
          } else {
            break;
          }
        }
      }
    }

    return {
      streakWeeks,
      streakWorkouts,
      monthCount,
      monthVolume,
      avgSets
    };
  }, [workouts]);

  // Calendar matrix calculation
  const viewYear = viewDate.getFullYear();
  const viewMonth = viewDate.getMonth();
  const monthNames = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
  ];

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const startingCol = (firstDayOfMonth + 6) % 7; // Monday = 0
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const handlePrevMonth = () => {
    setViewDate(new Date(viewYear, viewMonth - 1, 1));
  };

  const handleNextMonth = () => {
    setViewDate(new Date(viewYear, viewMonth + 1, 1));
  };

  const handleTodayMonth = () => {
    setViewDate(new Date());
  };

  // Toggle workout accordion details
  const toggleWorkoutExpand = async (workout) => {
    if (!workout) return;
    const wKey = String(workout.id || workout.start_time || '');
    if (!wKey) return;

    if (expandedWorkoutId === wKey) {
      setExpandedWorkoutId(null);
      return;
    }
    setExpandedWorkoutId(wKey);

    // If workout already contains its own local sets, prefill cache so it displays immediately
    if (Array.isArray(workout.sets) && workout.sets.length > 0 && !workoutDetailsCache[wKey]) {
      setWorkoutDetailsCache((prev) => ({ ...prev, [wKey]: workout }));
    }

    const numericId = (typeof workout.id === 'number' && workout.id > 0)
      ? workout.id
      : (typeof workout.id === 'string' && /^\d+$/.test(workout.id) ? parseInt(workout.id, 10) : null);

    if (numericId && (!workoutDetailsCache[wKey] || !workoutDetailsCache[wKey].sets || workoutDetailsCache[wKey].sets.length === 0)) {
      try {
        setLoadingDetail(true);
        const res = await fetch(`/api/workouts/${numericId}`);
        if (res.ok) {
          const data = await res.json();
          setWorkoutDetailsCache((prev) => ({ ...prev, [wKey]: data }));
        }
      } catch (err) {
        console.error('Error fetching workout details:', err);
      } finally {
        setLoadingDetail(false);
      }
    }
  };

  const handleSaveHistorySet = async (updatedFields) => {
    if (!editingSet) return;
    try {
      const setId = editingSet.id;
      const wKey = editingSet.workout_key || String(editingSet.workout_id || '');
      const numericSetId = (typeof setId === 'number' && setId > 0)
        ? setId
        : (typeof setId === 'string' && /^\d+$/.test(setId) ? parseInt(setId, 10) : null);

      if (numericSetId) {
        const res = await fetch(`/api/sets/${numericSetId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatedFields)
        });
        if (!res.ok) throw new Error('Update set failed');
      }

      // Update local cache for details
      if (wKey && workoutDetailsCache[wKey]) {
        setWorkoutDetailsCache(prev => {
          const cur = prev[wKey];
          if (!cur || !cur.sets) return prev;
          const updatedSets = cur.sets.map(s => (s.id === editingSet.id || (s.set_number === editingSet.set_number && s.exercise_name === editingSet.exercise_name)) ? { ...s, ...updatedFields } : s);
          return { ...prev, [wKey]: { ...cur, sets: updatedSets } };
        });
      }

      // Update localStorage backup so offline sync keeps edited values
      try {
        const uId = getTelegramUser().id;
        const uKey = 'gym_tracker_full_workouts_' + uId;
        const stored = JSON.parse(localStorage.getItem(uKey) || '[]');
        const wIdx = stored.findIndex(w => (wKey && (w.id === wKey || w.start_time === wKey)) || (w.sets && w.sets.some(s => s.id === setId)));
        if (wIdx !== -1) {
          const w = stored[wIdx];
          const updatedSets = (w.sets || []).map(s => (s.id === editingSet.id || (s.set_number === editingSet.set_number && s.exercise_name === editingSet.exercise_name)) ? { ...s, ...updatedFields } : s);
          const newVol = updatedSets.reduce((sum, s) => sum + ((parseFloat(s.weight) || 0) * (parseInt(s.reps, 10) || 0)), 0);
          stored[wIdx] = { ...w, sets: updatedSets, total_volume: newVol, total_sets: updatedSets.length };
          localStorage.setItem(uKey, JSON.stringify(stored));
          localStorage.setItem('gym_tracker_full_workouts_backup', JSON.stringify(stored));
        }
      } catch (e) {}

      triggerHaptic('success');
      setEditingSet(null);
      if (typeof onRefresh === 'function') onRefresh();
    } catch (e) {
      alert('Ошибка при сохранении изменений');
    }
  };

  const handleDeleteHistorySet = async (setId) => {
    if (!confirm('Удалить этот подход из истории?')) return;
    try {
      const wKey = editingSet?.workout_key || String(editingSet?.workout_id || '');
      const numericSetId = (typeof setId === 'number' && setId > 0)
        ? setId
        : (typeof setId === 'string' && /^\d+$/.test(setId) ? parseInt(setId, 10) : null);

      if (numericSetId) {
        await fetch(`/api/sets/${numericSetId}`, { method: 'DELETE' }).catch(() => {});
      }
      
      if (wKey && workoutDetailsCache[wKey]) {
        setWorkoutDetailsCache(prev => {
          const cur = prev[wKey];
          if (!cur || !cur.sets) return prev;
          const updatedSets = cur.sets.filter(s => s.id !== setId && !(s.set_number === editingSet?.set_number && s.exercise_name === editingSet?.exercise_name));
          return { ...prev, [wKey]: { ...cur, sets: updatedSets } };
        });
      }

      try {
        const uId = getTelegramUser().id;
        const uKey = 'gym_tracker_full_workouts_' + uId;
        const stored = JSON.parse(localStorage.getItem(uKey) || '[]');
        const wIdx = stored.findIndex(w => (wKey && (w.id === wKey || w.start_time === wKey)) || (w.sets && w.sets.some(s => s.id === setId)));
        if (wIdx !== -1) {
          const w = stored[wIdx];
          const updatedSets = (w.sets || []).filter(s => s.id !== setId && !(s.set_number === editingSet?.set_number && s.exercise_name === editingSet?.exercise_name));
          const newVol = updatedSets.reduce((sum, s) => sum + ((parseFloat(s.weight) || 0) * (parseInt(s.reps, 10) || 0)), 0);
          stored[wIdx] = { ...w, sets: updatedSets, total_volume: newVol, total_sets: updatedSets.length };
          localStorage.setItem(uKey, JSON.stringify(stored));
          localStorage.setItem('gym_tracker_full_workouts_backup', JSON.stringify(stored));
        }
      } catch (e) {}

      triggerHaptic('warning');
      setEditingSet(null);
      if (typeof onRefresh === 'function') onRefresh();
    } catch (e) {
      alert('Ошибка при удалении');
    }
  };

  // Filter workouts by selected date
  const filteredWorkouts = useMemo(() => {
    if (!selectedDate) return workouts;
    return workouts.filter((w) => {
      const d = parseSafeDate(w.start_time);
      if (!d) return false;
      const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return dateKey === selectedDate;
    });
  }, [workouts, selectedDate]);

  const todayStr = new Date().toISOString().split('T')[0];

  return (
    <div className="space-y-4">
      {/* 0. SUBTAB SWITCHER: WORKOUTS vs NUTRITION */}
      <div className="flex bg-[var(--neu-inset-bg)] p-1 rounded-2xl border border-[var(--neu-border-subtle)] shadow-md">
        <button
          type="button"
          onClick={() => { setHistorySubTab('workouts'); triggerHaptic('light'); }}
          className={`flex-1 py-2.5 rounded-xl text-xs font-black transition flex items-center justify-center space-x-2 cursor-pointer ${
            historySubTab === 'workouts'
              ? 'bg-[#fc4c02] text-white shadow-lg shadow-[#fc4c02]/25'
              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <span>🏋️</span>
          <span>Тренировки</span>
        </button>
        <button
          type="button"
          onClick={() => { setHistorySubTab('nutrition'); triggerHaptic('light'); }}
          className={`flex-1 py-2.5 rounded-xl text-xs font-black transition flex items-center justify-center space-x-2 cursor-pointer ${
            historySubTab === 'nutrition'
              ? 'bg-emerald-500 text-gym-950 font-black shadow-lg shadow-emerald-500/25'
              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <span>🥗</span>
          <span>История питания</span>
        </button>
      </div>

      {historySubTab === 'nutrition' ? (
        <NutritionHistoryTab />
      ) : (
        <>
          {/* 1. STREAK & MOTIVATIONAL STATS CARD (Strava Athletic Style) */}
          <div className="bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-3xl p-4 shadow-xl space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-[#fc4c02]/15 border border-[#fc4c02]/30 flex items-center justify-center text-xl">
              🔥
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-lg font-black text-slate-800 dark:text-white tracking-tight">
                  {stats.streakWorkouts > 0 
                    ? `${stats.streakWorkouts} ${getPluralWorkouts(stats.streakWorkouts)} подряд`
                    : stats.streakWeeks > 0 
                    ? `${stats.streakWeeks} ${getPluralWeeks(stats.streakWeeks)}`
                    : '0 тренировок'}
                </span>
                <span className="text-[10px] bg-[#fc4c02]/20 text-[#fc4c02] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">Стрик</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {stats.streakWorkouts > 0 
                  ? `🔥 Серия без пропусков • ${stats.streakWeeks} ${getPluralWeeks(stats.streakWeeks)} в зале`
                  : 'Начните тренировку, чтобы запустить серию'}
              </p>
            </div>
          </div>
        </div>

        {/* 3 Metrics Grid */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--neu-border-subtle)] text-center font-mono">
          <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-2.5">
            <span className="text-[10px] text-slate-400 dark:text-zinc-500 block uppercase font-bold tracking-wider">За месяц</span>
            <span className="text-sm font-black text-[#fc4c02]">{stats.monthCount} трен.</span>
          </div>

          <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-2.5">
            <span className="text-[10px] text-slate-400 dark:text-zinc-500 block uppercase font-bold tracking-wider">Тоннаж мес.</span>
            <span className="text-sm font-black text-slate-800 dark:text-white">
              {stats.monthVolume >= 1000 ? `${(stats.monthVolume / 1000).toFixed(1)} т` : `${Math.round(stats.monthVolume)} кг`}
            </span>
          </div>

          <div className="bg-[var(--neu-inset-bg)] border border-[var(--neu-border-subtle)] rounded-2xl p-2.5">
            <span className="text-[10px] text-slate-400 dark:text-zinc-500 block uppercase font-bold tracking-wider">Ср. сетов</span>
            <span className="text-sm font-black text-amber-500">{stats.avgSets}</span>
          </div>
        </div>
      </div>

      {/* 2. INTERACTIVE CALENDAR WIDGET (Strava Athletic Style) */}
      <div className="bg-[var(--neu-surface)] border border-[var(--neu-border)] rounded-3xl p-4 shadow-xl space-y-3">
        {/* Month Header & Controls */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <span className="text-base font-black text-slate-800 dark:text-white tracking-tight">
              {monthNames[viewMonth]} {viewYear}
            </span>
            {(viewMonth !== new Date().getMonth() || viewYear !== new Date().getFullYear()) && (
              <button
                onClick={handleTodayMonth}
                className="text-[10px] font-bold text-[#fc4c02] bg-[#fc4c02]/10 hover:bg-[#fc4c02]/20 border border-[#fc4c02]/30 px-2 py-0.5 rounded-lg transition"
              >
                Сегодня
              </button>
            )}
          </div>

          <div className="flex items-center space-x-1">
            <button
              onClick={handlePrevMonth}
              className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 active:scale-95 text-white flex items-center justify-center font-bold text-sm border border-white/10 transition"
              title="Предыдущий месяц"
            >
              ‹
            </button>
            <button
              onClick={handleNextMonth}
              className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 active:scale-95 text-white flex items-center justify-center font-bold text-sm border border-white/10 transition"
              title="Следующий месяц"
            >
              ›
            </button>
          </div>
        </div>

        {/* Days of Week Header */}
        <div className="grid grid-cols-7 gap-1 text-center font-mono text-[11px] font-bold text-zinc-500 pb-1">
          <span>Пн</span>
          <span>Вт</span>
          <span>Ср</span>
          <span>Чт</span>
          <span>Пт</span>
          <span className="text-amber-500/80">Сб</span>
          <span className="text-rose-500/80">Вс</span>
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7 gap-1.5 text-center">
          {/* Empty cells before first day */}
          {Array.from({ length: startingCol }).map((_, i) => (
            <div key={`empty-${i}`} className="h-9" />
          ))}

          {/* Month Days */}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const dayNum = i + 1;
            const dayStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
            const dayWorkouts = workoutsByDate[dayStr] || [];
            const hasWorkout = dayWorkouts.length > 0;
            const isToday = dayStr === todayStr;
            const isSelected = dayStr === selectedDate;

            return (
              <button
                key={dayStr}
                type="button"
                onClick={() => {
                  setSelectedDate((prev) => (prev === dayStr ? null : dayStr));
                  triggerHaptic('light');
                }}
                className={`h-9 rounded-xl flex flex-col items-center justify-center relative transition-all active:scale-95 font-mono text-xs ${
                  isSelected
                    ? 'bg-[#fc4c02] text-white font-black shadow-md shadow-[#fc4c02]/30 ring-2 ring-[#fc4c02]/50'
                    : hasWorkout
                    ? 'bg-[#fc4c02]/20 text-white font-extrabold border border-[#fc4c02]/50 hover:bg-[#fc4c02]/30'
                    : 'bg-white/[0.04] text-zinc-300 hover:text-white hover:bg-white/[0.08]'
                } ${isToday && !isSelected ? 'ring-2 ring-white/40 font-bold text-white' : ''}`}
              >
                <span>{dayNum}</span>
                {hasWorkout && !isSelected && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#fc4c02] shadow-[0_0_6px_rgba(252,76,2,0.9)] -mt-0.5" />
                )}
              </button>
            );
          })}
        </div>

        {/* Date Filter Badge if active */}
        {selectedDate && (
          <div className="pt-2 border-t border-white/5 flex items-center justify-between text-xs animate-in fade-in">
            <span className="text-zinc-300">
              Показаны тренировки за: <strong className="text-[#fc4c02] font-black">{formatDate(selectedDate)}</strong> ({filteredWorkouts.length})
            </span>
            <button
              onClick={() => setSelectedDate(null)}
              className="text-[11px] font-bold text-zinc-400 hover:text-white bg-white/5 hover:bg-white/10 px-2 py-0.5 rounded-lg border border-white/10"
            >
              ✕ Сбросить
            </button>
          </div>
        )}
      </div>

      {/* 3. WORKOUTS LIST WITH EXPANDABLE DETAILED SETS */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-black text-zinc-400 uppercase tracking-widest">
            {selectedDate ? `Сессии за ${formatDate(selectedDate)}` : `Все тренировки (${filteredWorkouts.length})`}
          </h3>
          <div className="flex items-center space-x-2">
            {selectedDate && (
              <button onClick={() => setSelectedDate(null)} className="text-[11px] text-[#fc4c02] font-bold hover:underline">
                Показать все
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddPastModal(true)}
              className="text-[11px] font-black text-white bg-[#fc4c02] hover:bg-[#e04402] px-3 py-1.5 rounded-xl active:scale-95 transition flex items-center space-x-1 shadow-md shadow-[#fc4c02]/20"
            >
              <span>+</span>
              <span>Внести вручную</span>
            </button>
          </div>
        </div>

        {filteredWorkouts.length === 0 ? (
          <div className="bg-[#18191d] border border-white/10 rounded-3xl p-6 text-center text-zinc-400 text-xs space-y-2">
            <p className="text-2xl">📋</p>
            <p className="font-bold text-white">Тренировок в истории пока нет</p>
            <p className="text-[11px] text-zinc-400 max-w-xs mx-auto">
              Завершите тренировку в режиме тренировки или внесите вчерашнюю тренировку вручную.
            </p>
            <button
              type="button"
              onClick={() => setShowAddPastModal(true)}
              className="mt-2 text-xs font-black bg-[#fc4c02] hover:bg-[#e04402] text-white px-4 py-2.5 rounded-xl shadow-md shadow-[#fc4c02]/20 active:scale-95 transition"
            >
              + Внести вчерашнюю тренировку
            </button>
          </div>
        ) : (
          filteredWorkouts.map((w, wIndex) => {
            const wKey = String(w.id || w.start_time || ('w_' + wIndex));
            const isExpanded = Boolean(expandedWorkoutId && expandedWorkoutId === wKey);
            const details = workoutDetailsCache[wKey];

            const effectiveSets = (details?.sets && details.sets.length > 0)
              ? details.sets
              : (Array.isArray(w.sets) && w.sets.length > 0)
                ? w.sets
                : [];

            // Group detailed sets by exercise name if available
            const groupedSets = effectiveSets.reduce((acc, s) => {
              const name = s.exercise_name || 'Упражнение';
              acc[name] = acc[name] || [];
              acc[name].push(s);
              return acc;
            }, {});

            return (
              <div
                key={wKey}
                className={`bg-[#18191d] border rounded-3xl p-4 space-y-3 transition-all ${
                  isExpanded ? 'border-[#fc4c02]/50 ring-2 ring-[#fc4c02]/20' : 'border-white/10 hover:border-white/20'
                }`}
              >
                {/* Header row */}
                <div
                  onClick={() => toggleWorkoutExpand(w)}
                  className="flex items-start justify-between cursor-pointer gap-2 select-none"
                >
                  <div className="space-y-1 flex-1">
                    <div className="flex items-center space-x-2">
                      <span className="font-black text-white text-sm leading-snug">{w.title}</span>
                      {w.is_active && (
                        <span className="text-[9px] font-black bg-[#fc4c02]/20 text-[#fc4c02] border border-[#fc4c02]/40 px-1.5 py-0.5 rounded-full uppercase live-dot">
                          В процессе
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-zinc-400 font-mono block">
                      {formatDate(w.start_time)} • {parseSafeDate(w.start_time)?.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) || ''}
                    </span>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-[11px] font-bold text-[#fc4c02] flex items-center space-x-1">
                      <span>{isExpanded ? 'Скрыть ▲' : 'Детали ▼'}</span>
                    </span>
                  </div>
                </div>

                {/* Quick stats pills */}
                {(() => {
                  const cardSets = (w.total_sets && w.total_sets > 0)
                    ? w.total_sets
                    : (Array.isArray(w.sets) && w.sets.length > 0)
                      ? w.sets.length
                      : (details?.sets?.length || 0);
                  const cardVol = (w.total_volume && w.total_volume > 0)
                    ? w.total_volume
                    : ((w.sets || details?.sets)
                        ? (w.sets || details.sets).reduce((s, set) => s + ((parseFloat(set.weight) || 0) * (parseInt(set.reps, 10) || 0)), 0)
                        : 0);

                  return (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5 text-xs font-mono">
                      <div className="text-zinc-400 flex items-center space-x-1">
                        <span>Подходов:</span>
                        <strong className="text-white font-black">{cardSets}</strong>
                      </div>
                      <div className="text-zinc-400 text-right flex items-center justify-end space-x-1">
                        <span>Тоннаж:</span>
                        <strong className="text-[#fc4c02] font-black">
                          {cardVol > 0 ? `${Math.round(cardVol).toLocaleString('ru-RU')} кг` : '0 кг'}
                        </strong>
                      </div>
                    </div>
                  );
                })()}

                {/* Expanded sets & exercises breakdown */}
                {isExpanded && (
                  <div className="pt-3 border-t border-white/10 space-y-3 animate-in fade-in duration-200">
                    {loadingDetail && !details && effectiveSets.length === 0 ? (
                      <div className="py-4 text-center text-xs text-zinc-400 font-mono animate-pulse">
                        Загрузка подходов...
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {w.notes && (
                          <div className="bg-[#121316] p-2.5 rounded-xl border border-white/5 text-[11px] text-zinc-300">
                            📝 {w.notes}
                          </div>
                        )}

                        {effectiveSets.length === 0 ? (
                          <div className="bg-[#121316] border border-white/5 rounded-2xl p-4 text-center space-y-2.5">
                            <p className="text-xs text-zinc-200 font-semibold">
                              Данные о подходах не были записаны или были сброшены сервером.
                            </p>
                            <p className="text-[11px] text-zinc-400">
                              Вы можете восстановить подходы в 1 клик через вставку отчета из Telegram или заполнив веса.
                            </p>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingWorkoutForSets(w);
                              }}
                              className="text-xs font-black bg-[#fc4c02] hover:bg-[#e04402] text-white px-4 py-2 rounded-xl shadow-lg shadow-[#fc4c02]/25 active:scale-95 transition"
                            >
                              + Восстановить / внести подходы
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                          {Object.entries(groupedSets).map(([exName, sList]) => (
                            <div key={exName} className="bg-[#121316] border border-white/5 rounded-2xl p-3 space-y-2">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-extrabold text-white">{exName}</span>
                                <span className="text-[10px] text-zinc-400 font-mono">{sList.length} сет.</span>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {sList.map((s, idx) => {
                                  const st = s.set_type || 'normal';
                                  const openEditModal = () => {
                                    triggerHaptic('light');
                                    setEditingSet({ ...s, workout_id: w.id, workout_key: wKey });
                                  };
                                  if (st === 'warmup') {
                                    return (
                                      <button
                                        key={s.id || idx}
                                        type="button"
                                        onClick={openEditModal}
                                        className="bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-mono font-bold text-[10px] px-2.5 py-1 rounded-lg flex items-center space-x-1 active:scale-95 transition cursor-pointer"
                                        title="Нажмите, чтобы изменить или удалить"
                                      >
                                        <span className="text-[9px] bg-amber-500 text-gym-950 font-black px-1 rounded">W</span>
                                        <span>{s.weight} кг × {s.reps}</span>
                                        <span className="text-[8px] text-amber-400">✏️</span>
                                      </button>
                                    );
                                  }
                                  if (st === 'drop') {
                                    return (
                                      <button
                                        key={s.id || idx}
                                        type="button"
                                        onClick={openEditModal}
                                        className="bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-300 font-mono font-bold text-[10px] px-2.5 py-1 rounded-lg flex items-center space-x-1 active:scale-95 transition cursor-pointer"
                                        title="Нажмите, чтобы изменить или удалить"
                                      >
                                        <span className="text-[9px] bg-purple-500 text-white font-black px-1 rounded">D</span>
                                        <span>{s.weight} кг × {s.reps}</span>
                                        <span className="text-[8px] text-purple-400">✏️</span>
                                      </button>
                                    );
                                  }
                                  if (st === 'failure') {
                                    return (
                                      <button
                                        key={s.id || idx}
                                        type="button"
                                        onClick={openEditModal}
                                        className="bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-mono font-bold text-[10px] px-2.5 py-1 rounded-lg flex items-center space-x-1 active:scale-95 transition cursor-pointer"
                                        title="Нажмите, чтобы изменить или удалить"
                                      >
                                        <span className="text-[9px] bg-rose-500 text-white font-black px-1 rounded">F</span>
                                        <span>{s.weight} кг × {s.reps}</span>
                                        <span className="text-[8px] text-rose-400">✏️</span>
                                      </button>
                                    );
                                  }
                                  return (
                                    <button
                                      key={s.id || idx}
                                      type="button"
                                      onClick={openEditModal}
                                      className="bg-white/5 hover:bg-white/10 border border-white/10 px-2.5 py-1 rounded-lg text-white font-mono font-bold text-[10px] flex items-center space-x-1 active:scale-95 transition cursor-pointer"
                                      title="Нажмите, чтобы изменить или удалить"
                                    >
                                      <span>#{s.set_number || idx + 1}: {s.weight} кг × {s.reps}</span>
                                      <span className="text-[8px] text-zinc-400">✏️</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Workout Action Footer: Add Sets & Delete Workout */}
                      <div className="pt-3 border-t border-white/5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingWorkoutForSets(w);
                          }}
                          className="text-[11px] font-bold text-zinc-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-1.5 rounded-xl flex items-center space-x-1.5 active:scale-95 transition cursor-pointer"
                        >
                          <span>📝</span>
                          <span>{effectiveSets.length === 0 ? 'Внести подходы' : 'Править подходы'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setWorkoutToDelete(w);
                          }}
                          className="text-[11px] font-bold text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 px-3 py-1.5 rounded-xl flex items-center space-x-1.5 active:scale-95 transition cursor-pointer"
                          title="Удалить эту тренировку"
                        >
                          <span>🗑️</span>
                          <span>Удалить</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
          })
        )}
      </div>

      {showAddPastModal && (
        <AddPastWorkoutModal
          isOpen={showAddPastModal}
          onClose={() => setShowAddPastModal(false)}
          exercises={exercises}
          onSaved={() => {
            if (typeof onRefresh === 'function') onRefresh();
          }}
        />
      )}

      {/* Restore / Add Sets to Existing Workout Modal */}
      {editingWorkoutForSets && (
        <AddSetsToWorkoutModal
          isOpen={!!editingWorkoutForSets}
          workout={editingWorkoutForSets}
          onClose={() => setEditingWorkoutForSets(null)}
          exercises={exercises}
          onSaved={(updatedW) => {
            const savedKey = String(updatedW.id || updatedW.start_time || '');
            if (savedKey) {
              setWorkoutDetailsCache(prev => ({ ...prev, [savedKey]: updatedW }));
            }
            if (typeof onRefresh === 'function') onRefresh();
          }}
        />
      )}

      {/* Edit Set Modal */}
      {editingSet && (
        <EditSetModal
          set={editingSet}
          onClose={() => setEditingSet(null)}
          onSave={handleSaveHistorySet}
          onDelete={handleDeleteHistorySet}
        />
      )}

      {/* Delete Workout Modal */}
      {workoutToDelete && (
        <DeleteWorkoutModal
          isOpen={!!workoutToDelete}
          workout={workoutToDelete}
          onClose={() => setWorkoutToDelete(null)}
          onDeleted={() => {
            if (typeof onRefresh === 'function') onRefresh();
          }}
        />
      )}
        </>
      )}
    </div>
  );
}

// ==========================================
// 📚 EXERCISES DIRECTORY SCREEN
// ==========================================
function ExercisesScreen({ exercises, exerciseGuides = {}, onRefresh }) {
  const [showAddModal, setShowAddModal] = useState(false);
  const [newExName, setNewExName] = useState('');
  const [newExCat, setNewExCat] = useState('Грудь');
  const [search, setSearch] = useState('');
  const [selectedGuideEx, setSelectedGuideEx] = useState(null);

  const filteredExercises = exercises.filter(ex => 
    ex.name.toLowerCase().includes(search.toLowerCase()) || 
    ex.category.toLowerCase().includes(search.toLowerCase())
  );

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newExName.trim()) return;
    try {
      const res = await fetch('/api/exercises', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newExName.trim(), category: newExCat })
      });
      if (res.ok) {
        setNewExName('');
        setShowAddModal(false);
        onRefresh();
      } else {
        const err = await res.json();
        alert(err.detail || 'Ошибка при создании упражнения');
      }
    } catch (e) {
      alert('Ошибка соединения');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-sm font-black text-zinc-300 uppercase tracking-wider">База упражнений</h2>
        <button
          onClick={() => setShowAddModal(true)}
          className="bg-[#fc4c02] hover:bg-[#e04402] text-white font-black text-xs px-3.5 py-2 rounded-xl flex items-center space-x-1.5 transition shadow-lg shadow-[#fc4c02]/25 active:scale-95 cursor-pointer"
        >
          <Icons.Plus />
          <span>Добавить</span>
        </button>
      </div>

      {/* Quick Search Bar */}
      <div className="relative">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск упражнения или группы мышц..."
          className="w-full bg-[#18191d] border border-white/10 rounded-2xl px-4 py-3 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#fc4c02] focus:ring-1 focus:ring-[#fc4c02] transition shadow-sm"
        />
        {search && (
          <button 
            onClick={() => setSearch('')}
            className="absolute right-3.5 top-3 text-zinc-400 hover:text-white text-xs"
          >
            ✕
          </button>
        )}
      </div>

      <div className="bg-[#18191d] border border-white/10 rounded-3xl divide-y divide-white/[0.04] overflow-hidden shadow-xl">
        {filteredExercises.length === 0 ? (
          <div className="p-8 text-center text-zinc-400 text-xs">
            Ничего не найдено
          </div>
        ) : (
          filteredExercises.map((ex) => {
            const hasGuide = !!exerciseGuides[ex.name];
            return (
              <div key={ex.id} className="p-3.5 flex items-center justify-between hover:bg-white/[0.03] transition">
                <div className="space-y-1 pr-2">
                  <span className="font-bold text-sm text-white block">{ex.name}</span>
                  <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-lg border ${categoryColors[ex.category] || categoryColors['Базовые']}`}>
                    {ex.category}
                  </span>
                </div>
                
                {hasGuide && (
                  <button
                    onClick={() => setSelectedGuideEx(ex.name)}
                    className="shrink-0 text-[11px] text-[#fc4c02] hover:text-white bg-[#fc4c02]/10 hover:bg-[#fc4c02] px-3 py-1.5 rounded-xl border border-[#fc4c02]/30 flex items-center space-x-1.5 font-black active:scale-95 transition cursor-pointer"
                  >
                    <svg className="w-3.5 h-3.5 text-current" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M8 5v14l11-7z"/>
                    </svg>
                    <span>Техника</span>
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Technique Modal in Exercise Encyclopedia */}
      <ExerciseVideoModal
        isOpen={!!selectedGuideEx}
        onClose={() => setSelectedGuideEx(null)}
        exerciseName={selectedGuideEx}
        guide={exerciseGuides[selectedGuideEx]}
      />

      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#18191d] border border-white/15 rounded-3xl p-5 max-w-xs w-full space-y-4 shadow-2xl">
            <h3 className="font-black text-base text-white">Новое упражнение</h3>
            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wide block mb-1">Название</label>
                <input
                  type="text"
                  required
                  placeholder="Например: Жим лежа"
                  value={newExName}
                  onChange={(e) => setNewExName(e.target.value)}
                  className="w-full bg-[#0f1013] border border-white/10 text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#fc4c02]"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wide block mb-1">Категория</label>
                <select
                  value={newExCat}
                  onChange={(e) => setNewExCat(e.target.value)}
                  className="w-full bg-[#0f1013] border border-white/10 text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#fc4c02]"
                >
                  <option value="Грудь">Грудь</option>
                  <option value="Спина">Спина</option>
                  <option value="Плечи">Плечи</option>
                  <option value="Руки">Руки</option>
                  <option value="Ноги">Ноги</option>
                  <option value="Пресс">Пресс</option>
                </select>
              </div>

              <div className="flex space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 font-bold text-xs rounded-xl"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-[#fc4c02] hover:bg-[#e04402] text-white font-black text-xs rounded-xl shadow-lg shadow-[#fc4c02]/25"
                >
                  Создать
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 👤 USER PROFILE SCREEN ("О СЕБЕ")
// ==========================================
function ProfileScreen({ profile, onUpdateProfile, onRestartOnboarding, onOpenAccountModal, onOpenGamification, theme, onToggleTheme }) {
  const [formData, setFormData] = useState({
    name: 'Атлет',
    gender: 'male',
    age: 28,
    height: 180,
    weight: 80,
    experience_level: 'intermediate',
    fitness_goal: 'hypertrophy',
    injuries: '',
    equipment: 'gym',
    ...profile
  });

  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    if (profile) {
      setFormData(prev => ({ ...prev, ...profile }));
    }
  }, [profile]);

  const heightM = (parseFloat(formData.height) || 180) / 100;
  const weightKg = parseFloat(formData.weight) || 80;
  const bmi = heightM > 0 ? (weightKg / (heightM * heightM)).toFixed(1) : 24.5;
  const bmiLabel = bmi < 18.5 ? 'Дефицит веса' : bmi <= 25 ? 'Норма' : bmi <= 30 ? 'Плотное' : 'Избыток';

  const commonInjuries = ['Плечи', 'Поясница', 'Колени', 'Кисти / Локти'];

  const toggleInjury = (name) => {
    const key = name.toLowerCase().split('/')[0].trim();
    const currentList = (formData.injuries || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    let updated;
    if (currentList.some(item => item.includes(key))) {
      updated = currentList.filter(item => !item.includes(key));
    } else {
      updated = [...currentList, key];
    }
    setFormData(prev => ({ ...prev, injuries: updated.join(', ') }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaveSuccess(false);
    const payload = {
      ...formData,
      age: parseInt(formData.age, 10) || 28,
      height: parseFloat(formData.height) || 180,
      weight: parseFloat(formData.weight) || 80
    };
    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const updated = await res.json();
        setFormData(updated);
        if (typeof onUpdateProfile === 'function') {
          onUpdateProfile(updated);
        }
        setSaveSuccess(true);
        triggerHaptic('success');
        setTimeout(() => setSaveSuccess(false), 3000);
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.detail || 'Ошибка при сохранении профиля');
      }
    } catch (err) {
      console.error('Save profile error:', err);
      alert('Ошибка при сохранении: ' + (err.message || 'Сбой соединения'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      {/* Title */}
      <div className="px-1">
        <h2 className="text-sm font-black text-zinc-300 uppercase tracking-wider">Профиль спортсмена (О себе)</h2>
        <p className="text-[11px] text-zinc-400 mt-0.5">Данные тела и здоровья используются алгоритмом для адаптации тренировок</p>
      </div>

      <form onSubmit={handleSave} className="space-y-3">
        {/* Section 0: Theme Customization */}
        <div className="bg-[#18191d] border border-white/10 rounded-3xl p-4 space-y-3 shadow-xl">
          <span className="text-[11px] font-black text-[#fc4c02] uppercase tracking-wider block">
            🎨 Стиль интерфейса
          </span>
          <div className="flex items-center justify-between bg-[#121316] border border-white/5 rounded-2xl p-3.5">
            <div className="space-y-0.5">
              <span className="text-xs font-bold text-white block">
                {theme === 'neu' || theme === 'light' ? '☀️ Светлый стиль (Clean Athletic Light)' : '🌙 Тёмный стиль (Strava Onyx Dark)'}
              </span>
              <p className="text-[10px] text-zinc-400">
                {theme === 'neu' || theme === 'light' ? 'Светлый чистый атлетический контраст' : 'Тёмный атлетический оникс с акцентами Strava Orange'}
              </p>
            </div>
            <NeuThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </div>

        {/* Athletic Gamification & Rank Card */}
        <div 
          onClick={onOpenGamification}
          className="bg-[#18191d] border border-white/10 rounded-3xl p-4 cursor-pointer active:scale-95 transition-all space-y-2 hover:border-[#fc4c02]/40 shadow-xl"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-[#fc4c02] uppercase tracking-wider block">
              ⚡ Ранг и Достижения Атлета
            </span>
            <span className="text-[11px] text-zinc-400 font-bold">
              Подробнее ➔
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <span className="text-3xl">{getTierDetails(formData?.tier).icon}</span>
              <div>
                <div className="font-extrabold text-sm text-white">
                  {getTierDetails(formData?.tier).label} • Уровень {formData?.level || 1}
                </div>
                <div className="text-[11px] text-zinc-400 font-mono">
                  {formData?.xp || 0} XP • ⚡ {formData?.fitpoints || 0} FitPoints
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs font-black font-mono text-[#fc4c02]">
                {formData?.total_volume_kg >= 1000 ? `${(formData.total_volume_kg / 1000).toFixed(1)} т` : `${Math.round(formData?.total_volume_kg || 0)} кг`}
              </div>
              <div className="text-[9px] text-zinc-400 uppercase font-bold">Тоннаж</div>
            </div>
          </div>
        </div>

        {/* Section 1: Body stats */}
        <div className="bg-[#18191d] border border-white/10 rounded-3xl p-4 space-y-3 shadow-xl">
          <span className="text-[11px] font-black text-[#fc4c02] uppercase tracking-wider block">
            📏 Физические параметры
          </span>

          <div className="grid grid-cols-2 gap-2.5">
            {/* Weight */}
            <div className="bg-[#121316] border border-white/5 rounded-2xl p-3 flex flex-col justify-between">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Вес тела</span>
              <div className="flex items-baseline space-x-1 my-1">
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={formData.weight}
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => e.target.select()}
                  onChange={(e) => setFormData({ ...formData, weight: cleanNumericInput(e.target.value, true) })}
                  className="w-20 bg-transparent text-2xl font-black text-white focus:outline-none font-mono"
                />
                <span className="text-xs text-zinc-400 font-bold">кг</span>
              </div>
              <span className="text-[9px] text-zinc-400 font-mono">Расчет базовых весов</span>
            </div>

            {/* Height */}
            <div className="bg-[#121316] border border-white/5 rounded-2xl p-3 flex flex-col justify-between">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Рост</span>
              <div className="flex items-baseline space-x-1 my-1">
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={formData.height}
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => e.target.select()}
                  onChange={(e) => setFormData({ ...formData, height: cleanNumericInput(e.target.value, false) })}
                  className="w-20 bg-transparent text-2xl font-black text-white focus:outline-none font-mono"
                />
                <span className="text-xs text-zinc-400 font-bold">см</span>
              </div>
              <span className="text-[9px] text-[#fc4c02] font-mono font-bold">ИМТ: {bmi} ({bmiLabel})</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {/* Age */}
            <div className="bg-[#121316] border border-white/5 rounded-2xl p-3">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">Возраст</span>
              <div className="flex items-baseline space-x-1">
                <input
                  type="text"
                  inputMode="numeric"
                  value={formData.age}
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => e.target.select()}
                  onChange={(e) => setFormData({ ...formData, age: cleanNumericInput(e.target.value, false) })}
                  className="w-16 bg-transparent text-xl font-black text-white focus:outline-none font-mono"
                />
                <span className="text-xs text-zinc-400 font-bold">лет</span>
              </div>
            </div>

            {/* Gender */}
            <div className="bg-[#121316] border border-white/5 rounded-2xl p-3">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">Пол</span>
              <div className="flex space-x-1.5 mt-1">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, gender: 'male' })}
                  className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                    formData.gender === 'male' 
                      ? 'bg-[#fc4c02] text-white font-black shadow-md shadow-[#fc4c02]/25' 
                      : 'bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10'
                  }`}
                >
                  Муж
                </button>
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, gender: 'female' })}
                  className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                    formData.gender === 'female' 
                      ? 'bg-[#fc4c02] text-white font-black shadow-md shadow-[#fc4c02]/25' 
                      : 'bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10'
                  }`}
                >
                  Жен
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Goals & Level */}
        <div className="bg-[#18191d] border border-white/10 rounded-3xl p-4 space-y-3 shadow-xl">
          <span className="text-[11px] font-black text-[#fc4c02] uppercase tracking-wider block">
            🎯 Главная цель и уровень
          </span>

          {/* Fitness Goal */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Цель тренировок</label>
            <div className="grid grid-cols-3 gap-1.5 text-xs">
              {[
                { id: 'hypertrophy', label: '🥩 Масса', desc: '8–12 повт.' },
                { id: 'strength', label: '⚡ Сила', desc: '5–7 повт.' },
                { id: 'fat_loss', label: '🔥 Рельеф', desc: '10–15 повт.' }
              ].map(g => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setFormData({ ...formData, fitness_goal: g.id })}
                  className={`p-2.5 rounded-2xl border flex flex-col items-center justify-center transition active:scale-95 ${
                    formData.fitness_goal === g.id
                      ? 'bg-[#fc4c02]/20 text-[#fc4c02] border-[#fc4c02]/50 font-black shadow-sm'
                      : 'bg-white/5 hover:bg-white/10 text-zinc-300 border-white/5 hover:border-white/10'
                  }`}
                >
                  <span className="text-xs font-bold">{g.label}</span>
                  <span className="text-[9px] opacity-75 mt-0.5 font-mono">{g.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Experience Level */}
          <div className="space-y-1 pt-1">
            <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wide">Опыт в силовом тренинге</label>
            <div className="grid grid-cols-3 gap-1.5 text-xs">
              {[
                { id: 'beginner', label: 'Новичок', desc: '< 1 года' },
                { id: 'intermediate', label: 'Средний', desc: '1–3 года' },
                { id: 'advanced', label: 'Опытный', desc: '3+ года' }
              ].map(l => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setFormData({ ...formData, experience_level: l.id })}
                  className={`p-2 rounded-2xl border flex flex-col items-center justify-center transition active:scale-95 ${
                    formData.experience_level === l.id
                      ? 'bg-[#fc4c02]/20 text-[#fc4c02] border-[#fc4c02]/50 font-black shadow-sm'
                      : 'bg-white/5 hover:bg-white/10 text-zinc-300 border-white/5 hover:border-white/10'
                  }`}
                >
                  <span className="text-xs font-bold">{l.label}</span>
                  <span className="text-[9px] opacity-75 mt-0.5">{l.desc}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Section 3: Joint Safety & Injuries */}
        <div className="bg-[#18191d] border border-white/10 rounded-3xl p-4 space-y-2.5 shadow-xl">
          <span className="text-[11px] font-black text-rose-400 uppercase tracking-wider block">
            🛡️ Суставы и травмы (Ограничения)
          </span>
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            Отметьте уязвимые суставы. Тренер автоматически добавит персональные акценты техники и защиты.
          </p>

          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {commonInjuries.map(inj => {
              const key = inj.toLowerCase().split('/')[0].trim();
              const active = (formData.injuries || '').toLowerCase().includes(key);
              return (
                <button
                  key={inj}
                  type="button"
                  onClick={() => toggleInjury(inj)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition active:scale-95 flex items-center space-x-1 ${
                    active
                      ? 'bg-rose-500/20 text-rose-300 border-rose-400/50 shadow-sm'
                      : 'bg-white/5 hover:bg-white/10 text-zinc-400 border-white/10 hover:text-white'
                  }`}
                >
                  <span>{active ? '⚠️' : '🛡️'}</span>
                  <span>{inj}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-1">
            <input
              type="text"
              placeholder="Дополнительные травмы (например: шея, колено)"
              value={formData.injuries}
              onChange={(e) => setFormData({ ...formData, injuries: e.target.value })}
              className="w-full bg-[#121316] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#fc4c02] transition"
            />
          </div>
        </div>

        {/* Section 4: Standalone PWA & Account Management */}
        <div className="bg-[#18191d] border border-white/10 rounded-3xl p-4 space-y-3 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <img src="/static/app-icon.png" alt="GymTracker" className="w-6 h-6 rounded-lg object-cover" />
              <span className="text-[11px] font-black text-[#fc4c02] uppercase tracking-wider block">
                Автономное веб-приложение (PWA)
              </span>
            </div>
            <span className="text-[10px] text-zinc-400 font-mono">
              {isStandalonePWA() ? '🚀 PWA Активно' : isInsideTelegram() ? '✈️ Telegram' : '🌐 Веб'}
            </span>
          </div>

          <p className="text-[11px] text-zinc-400 leading-relaxed">
            Вы можете запускать GymTracker прямо в <strong>Safari</strong> или <strong>Chrome</strong> и добавить на экран iPhone / Android как отдельное приложение.
          </p>

          {/* Personal URL Copy Card */}
          <div className="bg-[#121316] border border-white/5 rounded-2xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Персональная ссылка с вашим аккаунтом</span>
              <span className="text-[10px] font-mono text-[#fc4c02] font-bold">{getTelegramUser().id}</span>
            </div>
            <div className="flex items-center space-x-2">
              <input
                type="text"
                readOnly
                value={getPersonalAppUrl()}
                className="flex-1 bg-[#0f1013] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs font-mono text-zinc-300 select-all focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const url = getPersonalAppUrl();
                  try {
                    navigator.clipboard.writeText(url);
                    setLinkCopied(true);
                    triggerHaptic('success');
                    setTimeout(() => setLinkCopied(false), 2500);
                  } catch (e) {
                    prompt('Скопируйте ссылку:', url);
                  }
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 active:scale-95 ${
                  linkCopied 
                    ? 'bg-[#fc4c02] text-white font-black' 
                    : 'bg-[#fc4c02]/15 text-[#fc4c02] border border-[#fc4c02]/30 hover:bg-[#fc4c02]/25'
                }`}
              >
                {linkCopied ? '✓ Скопировано' : '📋 Копировать'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="py-2.5 px-3 bg-[#121316] border border-white/10 hover:border-white/20 rounded-2xl text-xs font-bold text-zinc-300 hover:text-white flex items-center justify-center space-x-1.5 transition active:scale-95 shadow-sm"
            >
              <span>📲</span>
              <span>Как установить PWA</span>
            </button>
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="py-2.5 px-3 bg-[#121316] border border-white/10 hover:border-white/20 rounded-2xl text-xs font-bold text-zinc-300 hover:text-white flex items-center justify-center space-x-1.5 transition active:scale-95 shadow-sm"
            >
              <span>🔑</span>
              <span>Сменить TG ID</span>
            </button>
          </div>
        </div>

        {/* Save Button */}
        <button
          type="submit"
          disabled={saving}
          className="w-full py-4 bg-[#fc4c02] hover:bg-[#e04402] text-white font-black text-sm rounded-2xl shadow-xl shadow-[#fc4c02]/25 active:scale-[0.98] transition flex items-center justify-center space-x-2 cursor-pointer"
        >
          {saving ? (
            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
          ) : saveSuccess ? (
            <>
              <Icons.Check />
              <span>✓ ПРОФИЛЬ СОХРАНЕН! ПРОГРАММА АДАПТИРОВАНА</span>
            </>
          ) : (
            <>
              <Icons.Check />
              <span>СОХРАНИТЬ ПРОФИЛЬ</span>
            </>
          )}
        </button>

        {/* Re-run Onboarding Wizard button */}
        {onRestartOnboarding && (
          <button
            type="button"
            onClick={onRestartOnboarding}
            className="w-full py-3 bg-white/5 hover:bg-white/10 text-zinc-300 font-bold text-xs rounded-2xl border border-white/10 flex items-center justify-center space-x-2 transition active:scale-95 shadow-sm"
          >
            <span>🔄 Перенастроить вводные данные (Мастер опроса)</span>
          </button>
        )}

        {/* Info Box */}
        <div className="bg-[#121316] border border-white/5 rounded-2xl p-3.5 space-y-1.5 text-xs text-zinc-400">
          <p className="font-bold text-zinc-200">
            🤖 Как профиль адаптирует тренировки:
          </p>
          <ul className="space-y-1 text-[11px] text-zinc-400 list-disc list-inside">
            <li><strong>Вес тела:</strong> расчет отягощений и % силы.</li>
            <li><strong>Цель:</strong> автоматическая смена целевых повторений (сила: 5–7, масса: 8–12, рельеф: 10–15).</li>
            <li><strong>Суставы:</strong> Gemini Coach предупреждает о безопасных углах прямо в карточке упражнения.</li>
          </ul>
        </div>
      </form>
    </div>
  );
}

// Global Error Boundary to prevent black/blank screens
class GlobalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, info) {
    console.error('[GlobalErrorBoundary caught]', error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#08090d] text-white flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 rounded-2xl bg-[#12141c] border border-red-500/30 flex items-center justify-center shadow-xl mb-4">
            <span className="text-3xl">⚠️</span>
          </div>
          <div className="text-base font-black text-white">Что-то пошло не так</div>
          <div className="text-xs text-zinc-400 mt-2 max-w-sm font-mono break-words bg-black/40 p-3 rounded-xl border border-white/5">
            {String(this.state.error?.message || this.state.error || 'Ошибка отрисовки')}
          </div>
          <button 
            onClick={() => { localStorage.clear(); window.location.reload(); }}
            className="mt-4 px-5 py-2.5 bg-[#22e584] text-[#08090d] font-black text-xs rounded-xl shadow-lg active:scale-95 transition"
          >
            Перезагрузить приложение
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Mount React Root
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <GlobalErrorBoundary>
    <App />
  </GlobalErrorBoundary>
);
