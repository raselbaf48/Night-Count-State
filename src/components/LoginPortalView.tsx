import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Download,
  Monitor,
  Smartphone,
  Shield,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {
  DayState,
  MasterAuthConfig,
  OperatorProfile,
  Rank,
  UserRole,
  WingConfig,
} from '../types/nightCount';
import { BAF_ALL_RANKS, BAF_TRADES } from '../data/initialData';
import {
  findExistingBdConflict,
  findOperatorByBd,
  findRegisteredUnitConflict,
  getAllConfiguredUnits,
} from '../utils/storage';
import { createMasterAuthConfig, verifyMasterCredentials } from '../utils/masterAuth';
import { getNativeDownloader } from '../utils/downloads';

export interface SignUpPayload {
  unit: string;
  wing: string;
  rank: Rank;
  bdNo: string;
  name: string;
  trade: string;
  flight?: string;
}

type RegisterFieldKey = 'unit' | 'wing' | 'rank' | 'bdNo' | 'name' | 'trade';

interface LoginPortalViewProps {
  dayState: DayState;
  wings: WingConfig[];
  recentUserIds: string[];
  masterAuthConfig: MasterAuthConfig | null;
  onRemoveRecentUserId: (bdNo: string) => void;
  onLogin: (operator: OperatorProfile) => void;
  onSignUp: (payload: SignUpPayload) => { ok: boolean; error?: string };
  onGuestLogin: () => void;
  onOpenMasterControlCenter: () => void;
  onMasterLogin: (masterUserId: string) => void;
  onRefreshMasterAuth?: () => Promise<MasterAuthConfig | null>;
  onSaveMasterAuth?: (
    config: MasterAuthConfig
  ) => Promise<{ synced: boolean; permissionPending?: boolean }>;
}

export const LoginPortalView: React.FC<LoginPortalViewProps> = ({
  dayState,
  wings,
  recentUserIds,
  masterAuthConfig,
  onRemoveRecentUserId,
  onLogin,
  onSignUp,
  onGuestLogin,
  onOpenMasterControlCenter,
  onMasterLogin,
  onRefreshMasterAuth,
  onSaveMasterAuth,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [userId, setUserId] = useState<string>('');
  const [loginPin, setLoginPin] = useState<string>('');
  const [showPinText, setShowPinText] = useState<boolean>(false);
  const [isFocused, setIsFocused] = useState(false);
  // Smart app-install block (OfficeMate pattern): Android -> APK,
  // desktop -> Windows installer, iPhone -> Home Screen hint. Shown in
  // browser tab and installed PWA alike; hidden only inside the native
  // Android app, the Wails PC shell, or when the Android app is already
  // installed on the device (getInstalledRelatedApps) — user rule
  // 2026-12-15. Detection is Chrome-only and an already-installed PWA
  // can cache the old manifest, so it can silently fail (user's phone,
  // 2026-12-15). Fallback: once the user taps Install here, remember it
  // in localStorage and hide the button from then on in this browser/PWA.
  const [appInstalled, setAppInstalled] = useState(false);
  const [installClicked, setInstallClicked] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem('nightcount_app_install_clicked_v1') === '1' ||
        document.cookie.includes('nightcount_app_install_clicked_v1=1')
      );
    } catch {
      return false;
    }
  });
  const rememberInstallClick = () => {
    try {
      localStorage.setItem('nightcount_app_install_clicked_v1', '1');
      document.cookie =
        'nightcount_app_install_clicked_v1=1; max-age=31536000; path=/; SameSite=Lax';
    } catch {
      // storage unavailable — button simply stays visible
    }
    setInstallClicked(true);
  };
  const [downloadHint, setDownloadHint] = useState('');
  useEffect(() => {
    const onInstalled = () => setAppInstalled(true);
    window.addEventListener('nc-app-installed', onInstalled);
    return () => window.removeEventListener('nc-app-installed', onInstalled);
  }, []);
  useEffect(() => {
    const nav = navigator as unknown as {
      getInstalledRelatedApps?: () => Promise<Array<{ id?: string }>>;
    };
    if (typeof nav.getInstalledRelatedApps !== 'function') return;
    void nav
      .getInstalledRelatedApps()
      .then((apps) => {
        if (apps?.some((a) => a.id === 'baf.nightcount.app')) {
          setAppInstalled(true);
        }
      })
      .catch(() => {});
  }, []);
  const downloadPlatform = useMemo<'android' | 'ios' | 'desktop'>(() => {
    if (typeof navigator === 'undefined') return 'desktop';
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
    return 'desktop';
  }, []);
  // NOTE: never test `'Capacitor' in window` — if the web bundle ever
  // imports @capacitor/core it sets window.Capacitor on the plain web
  // too and would hide the button everywhere (hit CAFE-UAV 2026-12-15).
  // Only the native bridge / a true native platform counts.
  const capacitorGlobal =
    typeof window !== 'undefined'
      ? (window as unknown as {
          Capacitor?: { isNativePlatform?: () => boolean; isNative?: boolean };
        }).Capacitor
      : undefined;
  const isNativeApp =
    typeof window !== 'undefined' &&
    (!!getNativeDownloader() ||
      capacitorGlobal?.isNativePlatform?.() === true ||
      capacitorGlobal?.isNative === true);
  const isStandalonePwa =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as unknown as Record<string, unknown>).standalone === true);
  const isWailsShell =
    typeof window !== 'undefined' &&
    ('wails' in window ||
      'go' in window ||
      !!(window as unknown as { chrome?: { webview?: unknown } }).chrome
        ?.webview);
  const [appVersionLabel, setAppVersionLabel] = useState('');
  useEffect(() => {
    const bridge = (
      window as unknown as {
        NightCountDownloader?: {
          getVersionName?: () => string;
          getVersionCode?: () => number;
        };
      }
    ).NightCountDownloader;
    try {
      const name = bridge?.getVersionName?.();
      if (name) {
        setAppVersionLabel(`App Version ${name}`);
        return;
      }
      const code = bridge?.getVersionCode?.();
      if (code) {
        setAppVersionLabel(`App Version ${code}`);
        return;
      }
    } catch {
      // fall through to the published version
    }
    void fetch(`/app-version.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((info: { versionName?: string } | null) => {
        if (info?.versionName) setAppVersionLabel(`Version ${info.versionName}`);
      })
      .catch(() => {});
  }, []);

  const [isPinFocused, setIsPinFocused] = useState(false);
  const [showRecentMenu, setShowRecentMenu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registerSuccess, setRegisterSuccess] = useState<string | null>(null);

  const pinInputRef = useRef<HTMLInputElement>(null);
  const logoTapRef = useRef<{ count: number; lastTapAt: number }>({ count: 0, lastTapAt: 0 });
  const pinCheckSeqRef = useRef(0);
  const masterLoginFiredRef = useRef(false);
  const allConfiguredUnits = useMemo(() => getAllConfiguredUnits(wings), [wings]);

  const handleLogoTap = () => {
    const now = Date.now();
    const prev = logoTapRef.current;
    const nextCount = now - prev.lastTapAt <= 2500 ? prev.count + 1 : 1;
    if (nextCount >= 5) {
      logoTapRef.current = { count: 0, lastTapAt: 0 };
      onOpenMasterControlCenter();
    } else {
      logoTapRef.current = { count: nextCount, lastTapAt: now };
    }
  };

  // Register form state — NO box is pre-filled by default, all use floating notched-border labels
  const [regUnit, setRegUnit] = useState<string>('');
  const [isCustomUnit, setIsCustomUnit] = useState<boolean>(false);
  const [regWing, setRegWing] = useState<string>('');
  const [isCustomWing, setIsCustomWing] = useState<boolean>(false);
  const [regRank, setRegRank] = useState<string>('');
  const [regBdNo, setRegBdNo] = useState<string>('');
  const [regName, setRegName] = useState<string>('');
  const [regTrade, setRegTrade] = useState<string>('');
  const [isCustomTrade, setIsCustomTrade] = useState<boolean>(false);
  const [focusedRegField, setFocusedRegField] = useState<RegisterFieldKey | null>(null);
  const [registerError, setRegisterError] = useState<string | null>(null);

  const userIdSectionRef = useRef<HTMLDivElement>(null);

  // Filter unit options when an existing Wing is selected; otherwise show all configured units
  const unitOptionsForSelectedWing = useMemo(() => {
    if (!isCustomWing && regWing.trim()) {
      const matchedWing = wings.find(
        (w) => w.name.toLowerCase() === regWing.trim().toLowerCase()
      );
      if (matchedWing) {
        return matchedWing.units;
      }
    }
    return allConfiguredUnits;
  }, [allConfiguredUnits, isCustomWing, regWing, wings]);

  // Close Recent Accounts dropdown when clicking outside the User ID section
  useEffect(() => {
    if (!showRecentMenu) return;
    const handleOutsideMouseDown = (e: MouseEvent) => {
      if (userIdSectionRef.current && !userIdSectionRef.current.contains(e.target as Node)) {
        setShowRecentMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, [showRecentMenu]);

  const getAccountPinDetails = (rawBd: string) => {
    const cleanId = rawBd.trim();
    if (!/^\d{6}$/.test(cleanId)) {
      return {
        matchedOperator: null,
        matchedAirman: null,
        role: 'USER' as UserRole,
        requiresPin: false,
        expectedPin: '',
        hasCustomPin: false,
      };
    }
    const conflict = findExistingBdConflict(dayState, cleanId);
    const matchedAirman = conflict?.airman || null;
    const matchedOperator = findOperatorByBd(dayState, cleanId);
    const role: UserRole =
      matchedAirman?.role || (cleanId === '474455' ? 'OWNER' : 'USER');
    const configuredPin = (matchedAirman?.adminPin || '').trim();
    const isElevated =
      role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'OWNER';
    const isDisabled = Boolean(matchedAirman?.disabled);
    const requiresPin = Boolean(
      matchedAirman &&
        matchedOperator &&
        (!isDisabled || role === 'OWNER') &&
        (isElevated || Boolean(configuredPin))
    );
    const expectedPin = configuredPin || '1124';
    return {
      matchedOperator,
      matchedAirman,
      role,
      isDisabled,
      requiresPin,
      expectedPin,
      hasCustomPin: Boolean(configuredPin),
    };
  };

  const isMasterIdMatch = useMemo(() => {
    if (!masterAuthConfig?.userId) return false;
    const clean = userId.trim().toLowerCase();
    return Boolean(clean) && clean === masterAuthConfig.userId.trim().toLowerCase();
  }, [masterAuthConfig, userId]);

  const activePinDetails = useMemo(
    () => getAccountPinDetails(userId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayState, userId]
  );

  // Show PIN box if it matches configured Master User ID, requires Admin/Owner PIN,
  // or is a custom/non-Nominal-Roll Master User ID (3+ chars)
  const isCustomMasterCandidate =
    userId.trim().length >= 3 && !activePinDetails.matchedOperator;
  const shouldShowPinBox =
    isMasterIdMatch || activePinDetails.requiresPin || isCustomMasterCandidate;
  const shouldAutoFocusPin = isMasterIdMatch || activePinDetails.requiresPin;

  // Automatically focus the PIN input box once an exact privileged BD No or configured Master ID is entered
  useEffect(() => {
    if (mode === 'login' && shouldAutoFocusPin) {
      setShowRecentMenu(false);
      const timer = window.setTimeout(() => {
        pinInputRef.current?.focus();
      }, 30);
      return () => window.clearTimeout(timer);
    }
  }, [mode, shouldAutoFocusPin]);

  const handleUserIdChange = (raw: string) => {
    const nextVal = raw.replace(/\s/g, '').slice(0, 40);
    pinCheckSeqRef.current += 1;
    masterLoginFiredRef.current = false;
    setUserId(nextVal);
    setLoginPin('');
    setError(null);
    setRegisterSuccess(null);
  };

  const handlePinChange = (rawPin: string) => {
    const cleanPin = rawPin.replace(/\s/g, '').slice(0, 24);
    setLoginPin(cleanPin);
    setError(null);

    const checkOperatorAutoLogin = () => {
      if (
        activePinDetails.requiresPin &&
        activePinDetails.matchedAirman &&
        activePinDetails.matchedOperator &&
        (!activePinDetails.isDisabled || activePinDetails.role === 'OWNER') &&
        cleanPin &&
        cleanPin === activePinDetails.expectedPin
      ) {
        onLogin(activePinDetails.matchedOperator);
      }
    };

    if ((isMasterIdMatch || isCustomMasterCandidate) && cleanPin.length >= 4) {
      const seq = ++pinCheckSeqRef.current;
      const attemptId = userId.trim();
      const verifyAgainst = async () => {
        let cfg = masterAuthConfig;
        if (!cfg && onRefreshMasterAuth) {
          cfg = await onRefreshMasterAuth();
        }
        if (cfg && attemptId.toLowerCase() === cfg.userId.trim().toLowerCase()) {
          const ok = await verifyMasterCredentials(cfg, attemptId, cleanPin);
          if (ok && seq === pinCheckSeqRef.current && !masterLoginFiredRef.current) {
            masterLoginFiredRef.current = true;
            onMasterLogin(cfg.userId);
            return;
          }
        }
        if (seq === pinCheckSeqRef.current) {
          checkOperatorAutoLogin();
        }
      };
      void verifyAgainst();
      return;
    }

    checkOperatorAutoLogin();
  };

  const loginWithId = async (rawId: string, providedPin?: string) => {
    setError(null);
    const cleanId = rawId.trim();
    if (!cleanId) {
      setError('Enter your 6-digit BD No or Master User ID.');
      return;
    }

    const candidatePin = (providedPin !== undefined ? providedPin : loginPin).trim();
    const details = getAccountPinDetails(cleanId);

    let activeMasterConfig = masterAuthConfig;
    if (
      onRefreshMasterAuth &&
      (!activeMasterConfig ||
        cleanId.toLowerCase() !== activeMasterConfig.userId.trim().toLowerCase())
    ) {
      const refreshed = await onRefreshMasterAuth();
      if (refreshed) {
        activeMasterConfig = refreshed;
      }
    }

    if (
      activeMasterConfig &&
      cleanId.toLowerCase() === activeMasterConfig.userId.trim().toLowerCase()
    ) {
      if (!candidatePin) {
        setShowRecentMenu(false);
        setError('Enter your Master PIN to continue.');
        window.setTimeout(() => pinInputRef.current?.focus(), 20);
        return;
      }
      const ok = await verifyMasterCredentials(activeMasterConfig, cleanId, candidatePin);
      if (ok) {
        if (!masterLoginFiredRef.current) {
          masterLoginFiredRef.current = true;
          onMasterLogin(activeMasterConfig.userId);
        }
        return;
      }
      // If this ID is also a 6-digit Nominal Roll operator and matches their normal Admin/Owner PIN, allow normal operator login
      if (
        details.matchedAirman &&
        details.matchedOperator &&
        (!details.isDisabled || details.role === 'OWNER') &&
        candidatePin === details.expectedPin
      ) {
        onLogin(details.matchedOperator);
        return;
      }
      setError('Invalid Master PIN. Please enter the correct PIN.');
      window.setTimeout(() => pinInputRef.current?.focus(), 20);
      return;
    }

    // If Master credentials have never been configured yet and the user enters a custom Master User ID + PIN on the portal
    if (!activeMasterConfig && !details.matchedOperator && cleanId.length >= 3) {
      if (!candidatePin || candidatePin.length < 4) {
        setShowRecentMenu(false);
        setError('Enter your Master PIN (at least 4 characters) to log in.');
        window.setTimeout(() => pinInputRef.current?.focus(), 20);
        return;
      }
      if (onSaveMasterAuth) {
        const config = await createMasterAuthConfig(cleanId, candidatePin);
        await onSaveMasterAuth(config);
        if (!masterLoginFiredRef.current) {
          masterLoginFiredRef.current = true;
          onMasterLogin(config.userId);
        }
        return;
      }
    }

    if (!/^\d{6}$/.test(cleanId)) {
      setError('Invalid Master User ID or PIN. Check your Master User ID or enter a 6-digit BD No.');
      return;
    }

    if (!details.matchedAirman || !details.matchedOperator) {
      setError(
        'User ID (BD No) not found in Nominal Roll. Please check your Master User ID, Register, or use Guest Login.'
      );
      return;
    }

    if (details.isDisabled && details.role !== 'OWNER') {
      setError(
        'This account is temporarily disabled. A higher-role administrator or Master Controller must re-enable it before login.'
      );
      return;
    }

    if (details.requiresPin) {
      if (!candidatePin) {
        setShowRecentMenu(false);
        setError(`Enter your ${details.role.replace('_', ' ')} Login PIN to continue.`);
        window.setTimeout(() => pinInputRef.current?.focus(), 20);
        return;
      }
      if (candidatePin !== details.expectedPin) {
        setError('Invalid Login PIN. Please enter the correct PIN.');
        window.setTimeout(() => pinInputRef.current?.focus(), 20);
        return;
      }
    }

    onLogin(details.matchedOperator);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setShowRecentMenu(false);
    void loginWithId(userId, loginPin);
  };

  const handleSelectRecent = (id: string) => {
    pinCheckSeqRef.current += 1;
    masterLoginFiredRef.current = false;
    setUserId(id);
    setLoginPin('');
    setShowRecentMenu(false);
    setError(null);
    setRegisterSuccess(null);
    const isMaster = Boolean(
      masterAuthConfig?.userId &&
        id.trim().toLowerCase() === masterAuthConfig.userId.trim().toLowerCase()
    );
    const details = getAccountPinDetails(id);
    if (isMaster || details.requiresPin || !details.matchedOperator) {
      window.setTimeout(() => pinInputRef.current?.focus(), 30);
      return;
    }
    void loginWithId(id, '');
  };

  const resetRegisterForm = () => {
    setRegUnit('');
    setIsCustomUnit(false);
    setRegWing('');
    setIsCustomWing(false);
    setRegRank('');
    setRegBdNo('');
    setRegName('');
    setRegTrade('');
    setIsCustomTrade(false);
    setFocusedRegField(null);
    setRegisterError(null);
  };

  const openRegisterMode = () => {
    setError(null);
    setRegisterSuccess(null);
    setShowRecentMenu(false);
    resetRegisterForm();
    setMode('signup');
  };

  const handleUnitSelectChange = (val: string) => {
    setRegisterError(null);
    if (val === '__CUSTOM__') {
      setIsCustomUnit(true);
      setRegUnit('');
      return;
    }
    const existingUnit = findRegisteredUnitConflict(dayState, val);
    if (existingUnit) {
      setRegisterError(
        `${existingUnit.unit} is already registered and cannot be registered again.`
      );
      return;
    }
    setRegUnit(val);
    if (!isCustomWing && val) {
      const parentWing = wings.find((w) =>
        w.units.some((u) => u.toLowerCase() === val.toLowerCase())
      );
      if (parentWing) {
        setRegWing(parentWing.name);
      }
    }
  };

  const handleWingSelectChange = (val: string) => {
    setRegisterError(null);
    if (val === '__CUSTOM__') {
      setIsCustomWing(true);
      setRegWing('');
      return;
    }
    setRegWing(val);
    if (!isCustomUnit && regUnit) {
      const matchedWing = wings.find((w) => w.name.toLowerCase() === val.toLowerCase());
      if (
        matchedWing &&
        !matchedWing.units.some((u) => u.toLowerCase() === regUnit.toLowerCase())
      ) {
        setRegUnit('');
      }
    }
  };

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterError(null);

    const cleanUnit = regUnit.trim();
    const cleanWing = regWing.trim();
    const cleanBd = regBdNo.replace(/\D/g, '').slice(0, 6);
    const cleanName = regName.trim();

    if (!cleanUnit) {
      setRegisterError('Please select or enter Office / Sqn / Unit.');
      return;
    }
    if (!cleanWing) {
      setRegisterError('Please select or enter Wing.');
      return;
    }
    if (!regRank) {
      setRegisterError('Please select your Rank.');
      return;
    }
    if (!/^\d{6}$/.test(cleanBd)) {
      setRegisterError('USER ID (BD No) must be exactly 6 digits.');
      return;
    }
    if (!cleanName) {
      setRegisterError('Please enter your Name.');
      return;
    }
    const cleanTrade = regTrade.trim();
    if (!cleanTrade) {
      setRegisterError('Please select or enter your Trade.');
      return;
    }

    const registeredUnitConflict = findRegisteredUnitConflict(dayState, cleanUnit);
    if (registeredUnitConflict) {
      setRegisterError(
        `${registeredUnitConflict.unit} is already registered. You cannot register an already-registered Office / Sqn.`
      );
      return;
    }

    if (findExistingBdConflict(dayState, cleanBd)) {
      setRegisterError(`USER ID ${cleanBd} is already registered. Please log in instead.`);
      return;
    }

    const res = onSignUp({
      unit: cleanUnit,
      wing: cleanWing,
      rank: regRank as Rank,
      bdNo: cleanBd,
      name: cleanName,
      trade: cleanTrade,
      flight: 'N/A',
    });

    if (!res.ok) {
      setRegisterError(res.error || 'Could not complete registration.');
      return;
    }

    const registeredRank = regRank;
    resetRegisterForm();
    setUserId('');
    setError(null);
    setRegisterSuccess(
      `Registered ${registeredRank} ${cleanName} (BD/${cleanBd}) and added to ${cleanUnit} (${cleanWing}) Nominal Roll & User Management. Log in with USER ID ${cleanBd}.`
    );
    setMode('login');
  };

  const getFloatLabelClass = (field: RegisterFieldKey, value: string, extraLeft = 'left-3.5') => {
    const isFieldFocused = focusedRegField === field;
    const isFloating = isFieldFocused || value.length > 0;
    return `absolute ${extraLeft} pointer-events-none transition-all duration-150 uppercase tracking-wider font-bold z-10 ${
      isFloating
        ? `top-1 -translate-y-1/2 px-1.5 bg-[#0d1728] text-[10px] ${
            isFieldFocused ? 'text-emerald-400' : 'text-slate-400'
          }`
        : 'top-[calc(50%+2px)] -translate-y-1/2 text-xs text-slate-400'
    }`;
  };

  const getFieldBorderClass = (field: RegisterFieldKey) =>
    focusedRegField === field ? 'border-emerald-500' : 'border-slate-700/80';

  const isLabelFloating = isFocused || userId.length > 0;
  const quickAccessIds = recentUserIds.slice(0, 3);

  return (
    <div className="min-h-screen bg-[#060c18] text-slate-100 flex items-center justify-center px-4 py-8 font-sans antialiased selection:bg-emerald-500 selection:text-black relative overflow-hidden">
      {/* Subtle radial background glow matching portal aesthetic */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(16, 185, 129, 0.09), rgba(6, 12, 24, 0) 60%)',
        }}
      />

      <div
        className={`relative w-full ${
          mode === 'signup' ? 'max-w-[460px]' : 'max-w-[380px]'
        } bg-[#0d1728] border border-slate-800/90 rounded-2xl p-7 sm:p-8 shadow-2xl shadow-black/70 transition-all`}
      >
        {/* Crest & Portal Title */}
        <div className="flex flex-col items-center text-center mb-6">
          <img
            src="/air-force-logo.png"
            alt="Bangladesh Air Force Crest"
            draggable={false}
            onClick={handleLogoTap}
            className="w-16 h-16 object-contain mb-3.5 drop-shadow-[0_0_6px_rgba(255,255,255,0.28)] select-none cursor-pointer"
          />

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-[10px] font-bold tracking-wider uppercase">
            <Shield className="w-3 h-3 shrink-0" />
            <span>{mode === 'signup' ? 'USER REGISTER' : 'USER LOGIN PORTAL'}</span>
          </div>

          <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-wide uppercase mt-3">
            BAF BASE ZHR
          </h1>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {mode === 'signup'
              ? 'Register to Office Nominal Roll & User Management'
              : 'Daily Night Count State'}
          </p>
        </div>

        {mode === 'login' ? (
          /* USER ID Login Form */
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {registerSuccess && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                <span>{registerSuccess}</span>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Floating Notched-Border USER ID Field + Inline Click-only Recent Accounts Box */}
            <div ref={userIdSectionRef} className="space-y-2.5">
              <div className="relative pt-1">
                <label
                  htmlFor="portal-user-id"
                  className={`absolute left-3.5 pointer-events-none transition-all duration-150 uppercase tracking-wider font-bold ${
                    isLabelFloating
                      ? `top-1 -translate-y-1/2 px-1.5 bg-[#0d1728] text-[10px] ${
                          isFocused ? 'text-emerald-400' : 'text-slate-400'
                        }`
                      : 'top-[calc(50%+2px)] -translate-y-1/2 text-xs text-slate-400'
                  }`}
                >
                  USER ID
                </label>
                <input
                  id="portal-user-id"
                  type="text"
                  inputMode="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={40}
                  value={userId}
                  onFocus={() => {
                    setIsFocused(true);
                    setShowRecentMenu(true);
                  }}
                  onClick={() => setShowRecentMenu(true)}
                  onBlur={() => setIsFocused(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setShowRecentMenu(false);
                    }
                  }}
                  onChange={(e) => handleUserIdChange(e.target.value)}
                  aria-label="USER ID"
                  className={`w-full bg-[#08101e] rounded-xl px-4 py-3 text-sm font-semibold text-white tracking-wider focus:outline-none transition-colors tabular-nums border ${
                    isFocused ? 'border-emerald-500' : 'border-slate-700/80'
                  }`}
                />
              </div>

              {/* Recent Accounts Box — shown ONLY on USER ID click/focus */}
              {showRecentMenu && quickAccessIds.length > 0 && (
                <div className="bg-[#08101e] border border-slate-700/90 rounded-xl overflow-hidden">
                  <div className="px-3.5 pt-2.5 pb-1.5 text-[10px] font-bold tracking-wider uppercase text-slate-400 border-b border-slate-800/60">
                    RECENT ACCOUNTS
                  </div>
                  <div className="divide-y divide-slate-800/50">
                    {quickAccessIds.map((recentId) => {
                      const matchedOp = findOperatorByBd(dayState, recentId);
                      return (
                        <div
                          key={recentId}
                          className="flex items-center justify-between px-3.5 py-2 hover:bg-slate-800/40 transition-colors"
                        >
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleSelectRecent(recentId)}
                            className="flex-1 flex items-center gap-2 text-left text-xs text-slate-200 hover:text-emerald-400 transition-colors cursor-pointer min-w-0"
                          >
                            <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            <span className="font-semibold tabular-nums">{recentId}</span>
                            {matchedOp && (
                              <span className="text-[11px] text-slate-400 truncate">
                                · {matchedOp.rank} {matchedOp.name}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveRecentUserId(recentId);
                              if (userId === recentId) {
                                setUserId('');
                                setLoginPin('');
                              }
                            }}
                            title={`Remove ${recentId} from recent accounts`}
                            className="p-1 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Master / Super Admin / Admin Login PIN Box — automatically shown when an elevated or Master User ID is entered */}
              {shouldShowPinBox && (
                <div className="space-y-2 pt-0.5 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px]">
                    <div className="flex items-center gap-1.5 text-emerald-300 font-semibold truncate">
                      <KeyRound className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">
                        {isMasterIdMatch
                          ? `Master Controller (${masterAuthConfig?.userId})`
                          : activePinDetails.matchedOperator
                            ? `${activePinDetails.matchedOperator.rank} ${activePinDetails.matchedOperator.name}`
                            : `Master Control Access (${userId.trim()})`}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[9px] font-extrabold uppercase tracking-wider shrink-0">
                      {isMasterIdMatch || !activePinDetails.matchedOperator
                        ? 'MASTER'
                        : activePinDetails.role}
                    </span>
                  </div>

                  <div className="relative pt-1">
                    <label
                      htmlFor="portal-login-pin"
                      className={`absolute left-3.5 pointer-events-none transition-all duration-150 uppercase tracking-wider font-bold z-10 ${
                        isPinFocused || loginPin.length > 0
                          ? `top-1 -translate-y-1/2 px-1.5 bg-[#0d1728] text-[10px] ${
                              isPinFocused ? 'text-emerald-400' : 'text-slate-400'
                            }`
                          : 'top-[calc(50%+2px)] -translate-y-1/2 text-xs text-slate-400'
                      }`}
                    >
                      {isMasterIdMatch || !activePinDetails.matchedOperator
                        ? 'MASTER CONTROL PIN'
                        : 'SUPER ADMIN / ADMIN LOGIN PIN'}
                    </label>
                    <input
                      ref={pinInputRef}
                      id="portal-login-pin"
                      type={showPinText ? 'text' : 'password'}
                      inputMode={
                        isMasterIdMatch || !activePinDetails.matchedOperator ? 'text' : 'numeric'
                      }
                      maxLength={24}
                      value={loginPin}
                      onFocus={() => setIsPinFocused(true)}
                      onBlur={() => setIsPinFocused(false)}
                      onChange={(e) => handlePinChange(e.target.value)}
                      aria-label="LOGIN PIN"
                      className={`w-full bg-[#08101e] rounded-xl pl-4 pr-10 py-3 text-sm font-semibold text-white tracking-widest focus:outline-none transition-colors tabular-nums border ${
                        isPinFocused ? 'border-emerald-500' : 'border-emerald-500/50'
                      }`}
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowPinText((v) => !v)}
                      title={showPinText ? 'Hide PIN' : 'Show PIN'}
                      className="absolute right-3 top-[calc(50%+2px)] -translate-y-1/2 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      {showPinText ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <div className="text-[10px] text-slate-400 px-1 flex items-center justify-between">
                    <span>PIN match করলে সাথে সাথে Auto Login হবে</span>
                    {!isMasterIdMatch &&
                      activePinDetails.matchedOperator &&
                      !activePinDetails.hasCustomPin && (
                        <span className="text-amber-300/90 font-semibold tabular-nums">
                          Default PIN: 1124
                        </span>
                      )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full py-3 px-4 rounded-xl bg-[#00c853] hover:bg-[#00e05d] text-slate-950 font-bold text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-emerald-950/50"
            >
              <LogIn className="w-4 h-4" />
              <span>LOGIN</span>
            </button>

            <button
              type="button"
              onClick={openRegisterMode}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 hover:text-emerald-200 text-xs font-bold tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 text-emerald-400" />
              <span>Register</span>
            </button>

            <button
              type="button"
              onClick={onGuestLogin}
              className="w-full py-2.5 px-4 rounded-xl bg-[#08101e] hover:bg-[#111e35] border border-slate-700/80 text-slate-300 hover:text-white text-xs font-semibold tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <User className="w-3.5 h-3.5 text-slate-400" />
              <span>Guest Login</span>
            </button>
          </form>
        ) : (
          /* Register Form — Floating notched-border labels matching Login Portal, zero default fills */
          <form onSubmit={handleRegisterSubmit} className="space-y-3">
            {registerError && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{registerError}</span>
              </div>
            )}

            {/* Office / Sqn / Unit (with Custom at bottom) + Wing side-by-side */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="relative pt-1">
                <label
                  htmlFor="register-unit"
                  className={getFloatLabelClass('unit', regUnit)}
                >
                  Sqn / Unit
                </label>
                {isCustomUnit ? (
                  <>
                    <input
                      id="register-unit"
                      type="text"
                      value={regUnit}
                      onFocus={() => setFocusedRegField('unit')}
                      onBlur={() => setFocusedRegField((prev) => (prev === 'unit' ? null : prev))}
                      onChange={(e) => {
                        setRegUnit(e.target.value);
                        setRegisterError(null);
                      }}
                      className={`w-full bg-[#08101e] rounded-xl pl-3.5 pr-11 py-3 text-xs font-semibold text-white focus:outline-none transition-colors border ${getFieldBorderClass(
                        'unit'
                      )}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomUnit(false);
                        setRegUnit('');
                        setFocusedRegField(null);
                      }}
                      className="absolute right-2.5 top-[calc(50%+2px)] -translate-y-1/2 text-[10px] font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      List
                    </button>
                  </>
                ) : (
                  <select
                    id="register-unit"
                    value={regUnit}
                    onFocus={() => setFocusedRegField('unit')}
                    onBlur={() => setFocusedRegField((prev) => (prev === 'unit' ? null : prev))}
                    onChange={(e) => handleUnitSelectChange(e.target.value)}
                    className={`w-full bg-[#08101e] rounded-xl pl-3.5 pr-7 py-3 text-xs font-semibold text-white focus:outline-none transition-colors cursor-pointer border ${getFieldBorderClass(
                      'unit'
                    )}`}
                  >
                    <option value="" disabled hidden></option>
                    {unitOptionsForSelectedWing.map((unitName) => {
                      const alreadyRegistered = Boolean(
                        findRegisteredUnitConflict(dayState, unitName)
                      );
                      return (
                        <option
                          key={`reg-u-${unitName}`}
                          value={unitName}
                          disabled={alreadyRegistered}
                          className={
                            alreadyRegistered
                              ? 'bg-[#0b1424] text-slate-500'
                              : 'bg-[#0b1424] text-slate-100'
                          }
                        >
                          {alreadyRegistered ? `${unitName} (Already Registered)` : unitName}
                        </option>
                      );
                    })}
                    <option
                      value="__CUSTOM__"
                      className="bg-[#0b1424] text-emerald-400 font-semibold"
                    >
                      + Custom...
                    </option>
                  </select>
                )}
              </div>

              <div className="relative pt-1">
                <label
                  htmlFor="register-wing"
                  className={getFloatLabelClass('wing', regWing)}
                >
                  Wing
                </label>
                {isCustomWing ? (
                  <>
                    <input
                      id="register-wing"
                      type="text"
                      value={regWing}
                      onFocus={() => setFocusedRegField('wing')}
                      onBlur={() => setFocusedRegField((prev) => (prev === 'wing' ? null : prev))}
                      onChange={(e) => {
                        setRegWing(e.target.value);
                        setRegisterError(null);
                      }}
                      className={`w-full bg-[#08101e] rounded-xl pl-3.5 pr-11 py-3 text-xs font-semibold text-white focus:outline-none transition-colors border ${getFieldBorderClass(
                        'wing'
                      )}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomWing(false);
                        setRegWing('');
                        setFocusedRegField(null);
                      }}
                      className="absolute right-2.5 top-[calc(50%+2px)] -translate-y-1/2 text-[10px] font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      List
                    </button>
                  </>
                ) : (
                  <select
                    id="register-wing"
                    value={regWing}
                    onFocus={() => setFocusedRegField('wing')}
                    onBlur={() => setFocusedRegField((prev) => (prev === 'wing' ? null : prev))}
                    onChange={(e) => handleWingSelectChange(e.target.value)}
                    className={`w-full bg-[#08101e] rounded-xl pl-3.5 pr-7 py-3 text-xs font-semibold text-white focus:outline-none transition-colors cursor-pointer border ${getFieldBorderClass(
                      'wing'
                    )}`}
                  >
                    <option value="" disabled hidden></option>
                    {wings.map((w) => (
                      <option
                        key={`reg-w-${w.id}`}
                        value={w.name}
                        className="bg-[#0b1424] text-slate-100"
                      >
                        {w.name}
                      </option>
                    ))}
                    <option
                      value="__CUSTOM__"
                      className="bg-[#0b1424] text-emerald-400 font-semibold"
                    >
                      + Custom...
                    </option>
                  </select>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="relative pt-1">
                <label
                  htmlFor="register-bd"
                  className={getFloatLabelClass('bdNo', regBdNo)}
                >
                  USER ID (BD No)
                </label>
                <input
                  id="register-bd"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={regBdNo}
                  onFocus={() => setFocusedRegField('bdNo')}
                  onBlur={() => setFocusedRegField((prev) => (prev === 'bdNo' ? null : prev))}
                  onChange={(e) => {
                    setRegBdNo(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setRegisterError(null);
                  }}
                  className={`w-full bg-[#08101e] rounded-xl px-3.5 py-3 text-xs font-semibold text-white tracking-wider tabular-nums focus:outline-none transition-colors border ${getFieldBorderClass(
                    'bdNo'
                  )}`}
                />
              </div>

              <div className="relative pt-1">
                <label
                  htmlFor="register-rank"
                  className={getFloatLabelClass('rank', regRank)}
                >
                  Rank
                </label>
                <select
                  id="register-rank"
                  value={regRank}
                  onFocus={() => setFocusedRegField('rank')}
                  onBlur={() => setFocusedRegField((prev) => (prev === 'rank' ? null : prev))}
                  onChange={(e) => {
                    setRegRank(e.target.value);
                    setRegisterError(null);
                  }}
                  className={`w-full bg-[#08101e] rounded-xl pl-3.5 pr-7 py-3 text-xs font-semibold text-white focus:outline-none transition-colors cursor-pointer border ${getFieldBorderClass(
                    'rank'
                  )}`}
                >
                  <option value="" disabled hidden></option>
                  {BAF_ALL_RANKS.map((r) => (
                    <option key={`reg-r-${r}`} value={r} className="bg-[#0b1424] text-slate-100">
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="relative pt-1">
                <label
                  htmlFor="register-name"
                  className={getFloatLabelClass('name', regName)}
                >
                  Name
                </label>
                <input
                  id="register-name"
                  type="text"
                  value={regName}
                  onFocus={() => setFocusedRegField('name')}
                  onBlur={() => setFocusedRegField((prev) => (prev === 'name' ? null : prev))}
                  onChange={(e) => {
                    setRegName(e.target.value);
                    setRegisterError(null);
                  }}
                  className={`w-full bg-[#08101e] rounded-xl px-3.5 py-3 text-xs font-semibold text-white focus:outline-none transition-colors border ${getFieldBorderClass(
                    'name'
                  )}`}
                />
              </div>

              <div className="relative pt-1">
                <label
                  htmlFor="register-trade"
                  className={getFloatLabelClass('trade', regTrade)}
                >
                  Trade
                </label>
                {isCustomTrade ? (
                  <>
                    <input
                      id="register-trade"
                      type="text"
                      value={regTrade}
                      onFocus={() => setFocusedRegField('trade')}
                      onBlur={() => setFocusedRegField((prev) => (prev === 'trade' ? null : prev))}
                      onChange={(e) => {
                        setRegTrade(e.target.value);
                        setRegisterError(null);
                      }}
                      className={`w-full bg-[#08101e] rounded-xl pl-3.5 pr-11 py-3 text-xs font-semibold text-white focus:outline-none transition-colors border ${getFieldBorderClass(
                        'trade'
                      )}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomTrade(false);
                        setRegTrade('');
                        setFocusedRegField(null);
                      }}
                      className="absolute right-2.5 top-[calc(50%+2px)] -translate-y-1/2 text-[10px] font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      List
                    </button>
                  </>
                ) : (
                  <select
                    id="register-trade"
                    value={regTrade}
                    onFocus={() => setFocusedRegField('trade')}
                    onBlur={() => setFocusedRegField((prev) => (prev === 'trade' ? null : prev))}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRegisterError(null);
                      if (val === '__CUSTOM__') {
                        setIsCustomTrade(true);
                        setRegTrade('');
                        return;
                      }
                      setRegTrade(val);
                    }}
                    className={`w-full bg-[#08101e] rounded-xl pl-3.5 pr-7 py-3 text-xs font-semibold text-white focus:outline-none transition-colors cursor-pointer border ${getFieldBorderClass(
                      'trade'
                    )}`}
                  >
                    <option value="" disabled hidden></option>
                    {BAF_TRADES.map((t) => (
                      <option key={`reg-t-${t}`} value={t} className="bg-[#0b1424] text-slate-100">
                        {t}
                      </option>
                    ))}
                    <option
                      value="__CUSTOM__"
                      className="bg-[#0b1424] text-emerald-400 font-semibold"
                    >
                      + Custom...
                    </option>
                  </select>
                )}
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 px-4 rounded-xl bg-[#00c853] hover:bg-[#00e05d] text-slate-950 font-bold text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-emerald-950/50 mt-1"
            >
              <UserPlus className="w-4 h-4" />
              <span>REGISTER</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setRegisterError(null);
                setMode('login');
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-[#08101e] hover:bg-[#111e35] border border-slate-700/80 text-slate-300 hover:text-white text-xs font-semibold tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-slate-400" />
              <span>Back to Login</span>
            </button>
          </form>
        )}

        {typeof window !== 'undefined' &&
        !isNativeApp &&
        !isWailsShell &&
        !appInstalled &&
        !installClicked ? (
          <div className="mt-7 pt-5 border-t border-slate-800/80">
            {downloadPlatform === 'android' ? (
              <a
                href="/NightCount.apk"
                download
                onClick={rememberInstallClick}
                className="w-full py-3 px-4 rounded-xl bg-[#0B1424] border border-emerald-500/35 hover:bg-emerald-500/10 text-emerald-300 font-bold text-xs tracking-wider uppercase flex items-center justify-center gap-2 transition-colors"
              >
                <Smartphone className="w-4 h-4" />
                <span>Install Android App</span>
                <Download className="w-4 h-4" />
              </a>
            ) : downloadPlatform === 'ios' ? (
              <button
                type="button"
                onClick={() =>
                  setDownloadHint(
                    'In Safari, tap the Share button, then "Add to Home Screen" — Night Count State will appear on your phone like an app.',
                  )
                }
                className="w-full py-3 px-4 rounded-xl bg-[#0B1424] border border-emerald-500/35 hover:bg-emerald-500/10 text-emerald-300 font-bold text-xs tracking-wider uppercase flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Smartphone className="w-4 h-4" />
                <span>Install iPhone App</span>
                <Download className="w-4 h-4" />
              </button>
            ) : (
              <a
                href="/NightCount-Setup.exe"
                download
                onClick={rememberInstallClick}
                className="w-full py-3 px-4 rounded-xl bg-[#0B1424] border border-emerald-500/35 hover:bg-emerald-500/10 text-emerald-300 font-bold text-xs tracking-wider uppercase flex items-center justify-center gap-2 transition-colors"
              >
                <Monitor className="w-4 h-4" />
                <span>Install PC App</span>
                <Download className="w-4 h-4" />
              </a>
            )}
            <p className="mt-2 text-center text-[11px] text-slate-500">
              {downloadHint ||
                (downloadPlatform === 'desktop'
                  ? 'Tap Install — the setup will download; open it to install Night Count State with a desktop shortcut. Same account.'
                  : 'Tap Install — the app will download; when it finishes, tap the download notification to install. Same account.')}
            </p>
            {/* Manual hide only inside the installed PWA, where auto
                detection can fail on a cached manifest. On the web auto
                detection works, so no manual option there (user rule
                2026-12-15). */}
            {isStandalonePwa ? (
              <button
                type="button"
                onClick={rememberInstallClick}
                className="mt-1 w-full text-center text-[11px] text-slate-500 underline underline-offset-2 cursor-pointer"
              >
                Already installed the app? Tap to hide this option
              </button>
            ) : null}
          </div>
        ) : null}

        {appVersionLabel ? (
          <p className="mt-5 text-center text-[11px] tracking-widest text-slate-500 uppercase">
            {appVersionLabel}
          </p>
        ) : null}
      </div>
    </div>
  );
};
