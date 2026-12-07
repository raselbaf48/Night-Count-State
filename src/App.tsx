/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { ControlsBar } from './components/ControlsBar';
import { Sidebar } from './components/Sidebar';
import { SettingsModal, SettingsTabId } from './components/SettingsModal';
import { DownloadsModal } from './components/DownloadsModal';
import { UnitStateView } from './components/UnitStateView';
import { ConsolidatedWingView } from './components/ConsolidatedWingView';
import { NominalRollView } from './components/NominalRollView';
import { PreparedByModal } from './components/PreparedByModal';
import { PrintReportModal } from './components/PrintReportModal';
import { OperatorAuthModal } from './components/OperatorAuthModal';
import { StateUpdateLogView } from './components/StateUpdateLogView';
import { LoginPortalView, SignUpPayload } from './components/LoginPortalView';
import { DatePickerModal } from './components/DatePickerModal';
import { MasterControlCenterModal } from './components/MasterControlCenterModal';
import {
  DayState,
  Airman,
  DisposalRecord,
  PreparedByInfo,
  UnitRowState,
  OperatorProfile,
  StateUpdateLogEntry,
  LoginHistoryEntry,
  WingConfig,
  Rank,
  UserRole,
  RolePermissionKey,
  RolePermissionsConfig,
  ThemePreference,
  MasterAuthConfig,
} from './types/nightCount';
import {
  loadDayState,
  saveDayState,
  loadSavedCustomDisposals,
  saveCustomDisposalsList,
  shiftDate,
  syncConsolidated155Row,
  getUnitAirmen,
  getActiveUnitAirmen,
  getAirmanEffectiveRole,
  isLowerRoleRemovingHigherRole,
  canEnableDisabledAirman,
  setUnitAirmen,
  getUnitRemarks,
  setUnitRemarks,
  loadUiPrefs,
  saveUiPrefs,
  savePreparedByStorage,
  getWingPreparedBy,
  loadHiddenQuickEditDisposals,
  saveHiddenQuickEditDisposals,
  normalizeDayState,
  carryForwardPriorUnitRows,
  sortAirmenBySeniority,
  findExistingBdConflict,
  findOperatorByBd,
  findRegisteredUnitConflict,
  getAllExistingBdUnitMap,
  loadVerifiedOperator,
  saveVerifiedOperator,
  clearVerifiedOperator,
  loadGuestSession,
  saveGuestSession,
  clearGuestSession,
  loadRecentUserIds,
  recordRecentUserId,
  removeRecentUserId,
  loadLoginHistory,
  saveLoginHistoryList,
  recordLoginHistoryEntry,
  mergeLoginHistoryLists,
  loadAppNotice,
  saveAppNoticeStorage,
  loadWingsConfig,
  saveWingsConfig,
  ensureDayStateHasConfiguredUnits,
  createStateUpdateLog,
  loadRolePermissions,
  saveRolePermissions,
  getUserRoleByBd,
  hasRolePermission,
  canManageRolePermission,
  loadThemePreference,
  saveThemePreference,
  applyMasterRosterToDayState,
  propagatePriorDayUpdateToLaterDays,
  syncRosterChangeAcrossStorage,
} from './utils/storage';
import {
  loadMasterAuthConfig,
  saveMasterAuthConfig,
  loadMasterSession,
  saveMasterSession,
  clearMasterSession,
} from './utils/masterAuth';
import {
  auth,
  ensureAnonymousAuth,
  onAuthStateChanged,
  testFirestoreConnection,
} from './firebase';
import {
  computeDayFingerprint,
  computeSettingsFingerprint,
  downloadDayFromCloud,
  downloadFromCloudOnEnter,
  downloadMasterAuthFromCloud,
  uploadDayToCloud,
  uploadMasterAuthToCloud,
  uploadSettingsToCloud,
  type CloudSettings,
} from './utils/firebaseSync';
import { createBlankUnitRow, DISPOSAL_OPTIONS, INITIAL_PREPARED_BY } from './data/initialData';
import {
  FileSpreadsheet,
  Users,
  History,
  Megaphone,
  X,
  Lock,
  UserCheck,
  Save,
  AlertTriangle,
} from 'lucide-react';
import { OfflineIndicator } from './components/OfflineIndicator';

const CLOUD_UPLOAD_DEBOUNCE_MS = 300; // Upload edits almost immediately so reloads never lose changes

export default function App() {
  const initialPrefs = React.useMemo(() => loadUiPrefs(), []);
  const [dateIso, setDateIso] = useState<string>(initialPrefs.dateIso);
  const [activeTab, setActiveTab] = useState<string>(initialPrefs.activeTab);
  const [wingSubTab, setWingSubTab] = useState<'consolidated' | 'log'>('consolidated');
  const [unitSubTab, setUnitSubTab] = useState<'state' | 'nominalRoll' | 'log'>(
    initialPrefs.unitSubTab
  );
  const [dayState, setDayState] = useState<DayState>(() => loadDayState(initialPrefs.dateIso));

  // Modals state
  const [isPreparedByOpen, setIsPreparedByOpen] = useState(false);
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  // Operator Authentication, Guest session, Sidebar & Settings state
  const [verifiedOperator, setVerifiedOperator] = useState<OperatorProfile | null>(() =>
    loadVerifiedOperator()
  );
  const [isGuestSession, setIsGuestSession] = useState<boolean>(() => loadGuestSession());
  const [recentUserIds, setRecentUserIds] = useState<string[]>(() => loadRecentUserIds());
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>(() => loadLoginHistory());
  const [appNotice, setAppNotice] = useState<string>(() => loadAppNotice());
  const [wings, setWings] = useState<WingConfig[]>(() => loadWingsConfig());
  const [activeWingId, setActiveWingId] = useState<string>(() => {
    const configured = loadWingsConfig();
    return (
      configured.find((w) => w.id === 'flying-wing' || w.name === 'Flying Wing')?.id ||
      configured[0]?.id ||
      'flying-wing'
    );
  });
  const [isNoticeDismissed, setIsNoticeDismissed] = useState(false);
  const [themePref, setThemePref] = useState<ThemePreference>(() => loadThemePreference());
  const [rolePermissions, setRolePermissions] = useState<RolePermissionsConfig>(() =>
    loadRolePermissions()
  );

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDownloadsOpen, setIsDownloadsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('theme');

  // Master Control Center state
  const [masterAuthConfig, setMasterAuthConfig] = useState<MasterAuthConfig | null>(() =>
    loadMasterAuthConfig()
  );
  const [isMasterSession, setIsMasterSession] = useState<boolean>(() => loadMasterSession());
  const [isMasterControlOpen, setIsMasterControlOpen] = useState(false);
  const [isMasterUnlocked, setIsMasterUnlocked] = useState(false);
  const [masterCloudSyncStatus, setMasterCloudSyncStatus] = useState<
    'idle' | 'synced' | 'local-only'
  >('idle');

  const verifiedOperatorRef = React.useRef<OperatorProfile | null>(verifiedOperator);
  const [isOperatorAuthOpen, setIsOperatorAuthOpen] = useState(false);
  const pendingAuthActionRef = React.useRef<(() => void) | null>(null);

  const requireOperatorAuth = React.useCallback((onSuccess: () => void) => {
    if (verifiedOperatorRef.current) {
      onSuccess();
      return;
    }
    pendingAuthActionRef.current = onSuccess;
    setIsOperatorAuthOpen(true);
  }, []);

  const handleOperatorAuthCancel = React.useCallback(() => {
    pendingAuthActionRef.current = null;
    setIsOperatorAuthOpen(false);
  }, []);

  const [isQuickEditActive, setIsQuickEditActive] = useState(false);

  // Staged Nominal Roll disposals (must click top Save button to commit; guards page navigation)
  const dayStateRef = React.useRef<DayState>(dayState);
  dayStateRef.current = dayState;
  const [pendingNominalDisposals, setPendingNominalDisposals] = useState<Record<string, string>>(
    {}
  );
  const [unsavedNavPrompt, setUnsavedNavPrompt] = useState<{
    onProceed: () => void;
  } | null>(null);

  const handleLogout = React.useCallback(() => {
    clearVerifiedOperator();
    clearGuestSession();
    clearMasterSession();
    verifiedOperatorRef.current = null;
    pendingAuthActionRef.current = null;
    setVerifiedOperator(null);
    setIsGuestSession(false);
    setIsMasterSession(false);
    setIsMasterUnlocked(false);
    setIsMasterControlOpen(false);
    setIsOperatorAuthOpen(false);
    setIsPreparedByOpen(false);
    setIsPrintOpen(false);
    setIsSettingsOpen(false);
    setIsMobileSidebarOpen(false);
    setIsQuickEditActive(false);
    setPendingNominalDisposals({});
    setUnsavedNavPrompt(null);
  }, []);

  // Cloud sync refs (ensures zero uploads unless data actually changed)
  const syncedDayHashesRef = React.useRef<Map<string, string>>(new Map());
  const syncedSettingsHashRef = React.useRef<string | null>(null);
  const dirtyDaysRef = React.useRef<Map<string, DayState>>(new Map());
  const dirtySettingsRef = React.useRef<CloudSettings | null>(null);
  const fetchedCloudDatesRef = React.useRef<Set<string>>(new Set());
  const userEditedDatesRef = React.useRef<Set<string>>(new Set());
  const uploadTimerRef = React.useRef<number | null>(null);
  const isFlushingRef = React.useRef<boolean>(false);

  const flushCloudUploads = React.useCallback(async () => {
    if (uploadTimerRef.current !== null) {
      window.clearTimeout(uploadTimerRef.current);
      uploadTimerRef.current = null;
    }
    if (isFlushingRef.current) return;

    const hasDirtyDays = dirtyDaysRef.current.size > 0;
    const hasDirtySettings = dirtySettingsRef.current !== null;
    if (!hasDirtyDays && !hasDirtySettings) return;

    isFlushingRef.current = true;
    try {
      const daysToUpload = Array.from(dirtyDaysRef.current.entries());
      for (const [dIso, dState] of daysToUpload) {
        const nextHash = computeDayFingerprint(dState);
        if (syncedDayHashesRef.current.get(dIso) === nextHash) {
          dirtyDaysRef.current.delete(dIso);
          continue;
        }
        await uploadDayToCloud(dState);
        syncedDayHashesRef.current.set(dIso, nextHash);
        dirtyDaysRef.current.delete(dIso);
      }

      if (dirtySettingsRef.current) {
        const pendingSettings = dirtySettingsRef.current;
        const nextSettingsHash = computeSettingsFingerprint(pendingSettings);
        if (syncedSettingsHashRef.current !== nextSettingsHash) {
          await uploadSettingsToCloud(pendingSettings);
          syncedSettingsHashRef.current = nextSettingsHash;
        }
        dirtySettingsRef.current = null;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg !== 'AUTH_REQUIRED' && msg !== 'CLOUD_UNAVAILABLE') {
        console.error('Cloud upload deferred:', err);
      }
    } finally {
      isFlushingRef.current = false;
    }
  }, []);

  const scheduleCloudUpload = React.useCallback(() => {
    if (dirtyDaysRef.current.size === 0 && !dirtySettingsRef.current) {
      if (uploadTimerRef.current !== null) {
        window.clearTimeout(uploadTimerRef.current);
        uploadTimerRef.current = null;
      }
      return;
    }
    if (uploadTimerRef.current !== null) {
      window.clearTimeout(uploadTimerRef.current);
    }
    uploadTimerRef.current = window.setTimeout(() => {
      void flushCloudUploads();
    }, CLOUD_UPLOAD_DEBOUNCE_MS);
  }, [flushCloudUploads]);

  const markDayChangedForCloud = React.useCallback(
    (nextState: DayState) => {
      userEditedDatesRef.current.add(nextState.date);
      const nextHash = computeDayFingerprint(nextState);
      if (syncedDayHashesRef.current.get(nextState.date) === nextHash) {
        dirtyDaysRef.current.delete(nextState.date);
      } else {
        dirtyDaysRef.current.set(nextState.date, nextState);
      }
      scheduleCloudUpload();
    },
    [scheduleCloudUpload]
  );

  const markSettingsChangedForCloud = React.useCallback(
    (
      preparedBy: PreparedByInfo,
      savedCustomDisposals: string[],
      overrides?: {
        loginHistory?: LoginHistoryEntry[];
        appNotice?: string;
        wings?: WingConfig[];
        rolePermissions?: RolePermissionsConfig;
      }
    ) => {
      const candidate: CloudSettings = {
        preparedBy,
        savedCustomDisposals,
        hiddenQuickEditDisposals: loadHiddenQuickEditDisposals(),
        loginHistory: overrides?.loginHistory ?? loadLoginHistory(),
        appNotice: overrides?.appNotice ?? loadAppNotice(),
        wings: overrides?.wings ?? loadWingsConfig(),
        rolePermissions: overrides?.rolePermissions ?? loadRolePermissions(),
      };
      const nextHash = computeSettingsFingerprint(candidate);
      if (syncedSettingsHashRef.current === nextHash) {
        dirtySettingsRef.current = null;
      } else {
        dirtySettingsRef.current = candidate;
      }
      scheduleCloudUpload();
    },
    [scheduleCloudUpload]
  );

  const handleGuestLogin = React.useCallback(() => {
    saveGuestSession(true);
    setIsGuestSession(true);
    const defaultWing = wings[0];
    if (defaultWing) {
      setActiveWingId(defaultWing.id);
      setActiveTab(defaultWing.name);
    }
    setWingSubTab('consolidated');
    setUnitSubTab('state');
    setIsPreparedByOpen(false);
    setIsQuickEditActive(false);

    const nextHistory = recordLoginHistoryEntry(
      { bdNo: 'GUEST', rank: '', name: 'Guest User', trade: '', flight: 'View Only' },
      'Guest'
    );
    setLoginHistory(nextHistory);
    markSettingsChangedForCloud(
      dayState.preparedBy,
      dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
      { loginHistory: nextHistory }
    );
    void flushCloudUploads();
  }, [dayState.preparedBy, dayState.savedCustomDisposals, flushCloudUploads, markSettingsChangedForCloud, wings]);

  const handleOperatorVerified = React.useCallback(
    (operator: OperatorProfile) => {
      const loginMode: LoginHistoryEntry['mode'] = isOperatorAuthOpen ? 'Auth Box' : 'Portal';
      saveVerifiedOperator(operator);
      clearGuestSession();
      setIsGuestSession(false);
      verifiedOperatorRef.current = operator;
      setVerifiedOperator(operator);
      setIsOperatorAuthOpen(false);

      if (loginMode === 'Portal') {
        let operatorUnit = findExistingBdConflict(dayState, operator.bdNo)?.unit || null;
        if (!operatorUnit) {
          const logs = dayState.updateLogs || [];
          for (let i = logs.length - 1; i >= 0; i -= 1) {
            if (logs[i]?.operator?.bdNo?.trim() === operator.bdNo.trim() && logs[i].unitName) {
              operatorUnit = logs[i].unitName;
              break;
            }
          }
        }
        if (operatorUnit) {
          const matchedWing = wings.find((w) =>
            w.units.some((u) => u.toLowerCase() === operatorUnit!.toLowerCase())
          );
          const canonicalUnit =
            matchedWing?.units.find((u) => u.toLowerCase() === operatorUnit!.toLowerCase()) ||
            operatorUnit;
          if (matchedWing) {
            setActiveWingId(matchedWing.id);
          }
          setActiveTab(canonicalUnit);
          setUnitSubTab('state');
          setWingSubTab('consolidated');
          setIsPreparedByOpen(false);
          setIsQuickEditActive(false);
        }
      }

      // Recent accounts are saved strictly in local storage per device (never synced across devices)
      const nextRecent = recordRecentUserId(operator.bdNo);
      const nextHistory = recordLoginHistoryEntry(operator, loginMode);
      setRecentUserIds(nextRecent);
      setLoginHistory(nextHistory);
      markSettingsChangedForCloud(
        dayState.preparedBy,
        dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
        { loginHistory: nextHistory }
      );
      void flushCloudUploads();

      const nextAction = pendingAuthActionRef.current;
      pendingAuthActionRef.current = null;
      if (nextAction) {
        nextAction();
      }
    },
    [dayState, flushCloudUploads, isOperatorAuthOpen, markSettingsChangedForCloud, wings]
  );

  const handleSignUpFromPortal = React.useCallback(
    (payload: SignUpPayload): { ok: boolean; error?: string } => {
      const cleanName = payload.name.trim();
      const cleanBd = payload.bdNo.replace(/\D/g, '').slice(0, 6);
      const targetUnit = payload.unit.trim();
      const targetWing = payload.wing.trim();

      if (!targetUnit) {
        return { ok: false, error: 'Please select or enter Office / Sqn / Unit.' };
      }
      if (!targetWing) {
        return { ok: false, error: 'Please select or enter Wing.' };
      }
      if (!cleanName) {
        return { ok: false, error: 'Please enter your name.' };
      }
      if (!/^\d{6}$/.test(cleanBd)) {
        return { ok: false, error: 'USER ID (BD No) must be exactly 6 digits.' };
      }

      const registeredUnitConflict = findRegisteredUnitConflict(dayState, targetUnit);
      if (registeredUnitConflict) {
        return {
          ok: false,
          error: `${registeredUnitConflict.unit} is already registered. You cannot register an already-registered Office / Sqn.`,
        };
      }

      const conflict = findExistingBdConflict(dayState, cleanBd);
      if (conflict) {
        return {
          ok: false,
          error: `USER ID ${cleanBd} is already registered to ${conflict.airman.rank} ${conflict.airman.name} (${conflict.unit}). Please log in instead.`,
        };
      }

      // Ensure selected/custom Wing & Unit exist in wings configuration
      let nextWings = wings;
      let wingsChanged = false;
      const existingUnitWing = wings.find((w) =>
        w.units.some((u) => u.toLowerCase() === targetUnit.toLowerCase())
      );
      const existingTargetWing = wings.find(
        (w) => w.name.toLowerCase() === targetWing.toLowerCase()
      );

      if (!existingTargetWing) {
        const newWing: WingConfig = {
          id: `wing-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name: targetWing,
          shortName: targetWing.slice(0, 12).toUpperCase(),
          units: existingUnitWing ? [] : [targetUnit],
        };
        nextWings = saveWingsConfig([...wings, newWing]);
        setWings(nextWings);
        wingsChanged = true;
      } else if (!existingUnitWing) {
        nextWings = saveWingsConfig(
          wings.map((w) =>
            w.id === existingTargetWing.id ? { ...w, units: [...w.units, targetUnit] } : w
          )
        );
        setWings(nextWings);
        wingsChanged = true;
      }

      const canonicalUnit =
        existingUnitWing?.units.find((u) => u.toLowerCase() === targetUnit.toLowerCase()) ||
        targetUnit;

      const resolvedFlight = (payload.flight || '').trim() || 'N/A';

      const operatorProfile: OperatorProfile = {
        bdNo: cleanBd,
        rank: payload.rank,
        name: cleanName,
        trade: payload.trade,
        flight: resolvedFlight,
      };

      const newAirman: Airman = {
        id: `airman-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rank: payload.rank,
        name: cleanName,
        bdNo: cleanBd,
        trade: payload.trade,
        flight: resolvedFlight,
        unit: canonicalUnit,
        role: 'USER',
        status: 'on_parade',
      };

      const currentList = getUnitAirmen(dayState, canonicalUnit);
      const updatedList = sortAirmenBySeniority([...currentList, newAirman]);
      const withAirman = ensureDayStateHasConfiguredUnits(
        setUnitAirmen(dayState, canonicalUnit, updatedList),
        nextWings
      );
      const syncedUnits = syncConsolidated155Row(withAirman.consolidatedUnits, withAirman);
      const entry = createStateUpdateLog(
        withAirman.date,
        'Nominal Roll',
        canonicalUnit,
        `Registered & added ${payload.rank} ${cleanName} (BD ${cleanBd}) to ${canonicalUnit} Nominal Roll & User Management`,
        operatorProfile
      );
      const nextLogs = [...(withAirman.updateLogs || []), entry].slice(-500);
      const fullySynced: DayState = {
        ...withAirman,
        consolidatedUnits: syncedUnits,
        updateLogs: nextLogs,
        lastUpdatedAt: Date.now(),
      };

      userEditedDatesRef.current.add(fullySynced.date);
      saveDayState(fullySynced);
      const rosterAffectedDays = syncRosterChangeAcrossStorage(fullySynced);
      rosterAffectedDays.forEach((d) => markDayChangedForCloud(d));
      markDayChangedForCloud(fullySynced);
      setDayState(fullySynced);

      // Recent accounts remain strictly local to this device
      const nextRecent = recordRecentUserId(cleanBd);
      setRecentUserIds(nextRecent);
      if (wingsChanged) {
        markSettingsChangedForCloud(
          fullySynced.preparedBy,
          fullySynced.savedCustomDisposals ?? loadSavedCustomDisposals(),
          { wings: nextWings }
        );
      }
      void flushCloudUploads();

      return { ok: true };
    },
    [dayState, flushCloudUploads, markDayChangedForCloud, markSettingsChangedForCloud, wings]
  );

  const handleRemoveRecentUserId = React.useCallback((bdNo: string) => {
    const nextRecent = removeRecentUserId(bdNo);
    setRecentUserIds(nextRecent);
  }, []);

  // Persist current date, tab, and sub-tab so user's view never resets
  useEffect(() => {
    saveUiPrefs({
      dateIso,
      activeTab,
      unitSubTab: unitSubTab === 'log' ? 'state' : unitSubTab,
    });
  }, [dateIso, activeTab, unitSubTab]);

  // Always start at the top when switching views/tabs/Nominal Roll so user doesn't have to scroll
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab, unitSubTab, wingSubTab]);

  // Warn browser close/refresh if Nominal Roll has unsaved disposal changes
  useEffect(() => {
    if (isGuestSession || Object.keys(pendingNominalDisposals).length === 0) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isGuestSession, pendingNominalDisposals]);

  // Apply Theme Preference (System / Light / Dark) cleanly on html[data-theme]
  useEffect(() => {
    const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    const applyResolvedTheme = () => {
      const resolved: 'light' | 'dark' =
        themePref === 'system'
          ? media && !media.matches
            ? 'light'
            : 'dark'
          : themePref;
      document.documentElement.setAttribute('data-theme', resolved);
      document.documentElement.style.backgroundColor = '';
      document.documentElement.style.color = '';
    };
    applyResolvedTheme();
    if (themePref === 'system' && media) {
      media.addEventListener('change', applyResolvedTheme);
      return () => media.removeEventListener('change', applyResolvedTheme);
    }
    return undefined;
  }, [themePref]);

  const handleChangeThemePref = (pref: ThemePreference) => {
    const saved = saveThemePreference(pref);
    setThemePref(saved);
  };

  // Auth listener & initial Cloud download on entering the app
  useEffect(() => {
    void testFirestoreConnection();
    void ensureAnonymousAuth();

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (user) {
        if (dirtyDaysRef.current.size > 0 || dirtySettingsRef.current) {
          void flushCloudUploads();
        }
      } else {
        void ensureAnonymousAuth();
      }
    });

    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        if (dirtyDaysRef.current.size > 0 || dirtySettingsRef.current) {
          void flushCloudUploads();
        }
      }
    };
    const handleOnline = () => {
      if (dirtyDaysRef.current.size > 0 || dirtySettingsRef.current) {
        void flushCloudUploads();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', handleVisibilityOrHide);
    window.addEventListener('online', handleOnline);

    // Download latest state & master auth config from Cloud when entering the app
    const bootDateIso = initialPrefs.dateIso;
    let cancelled = false;
    (async () => {
      try {
        const [result, cloudMaster] = await Promise.all([
          downloadFromCloudOnEnter(bootDateIso),
          downloadMasterAuthFromCloud(),
        ]);
        if (cancelled) return;

        if (cloudMaster) {
          const localMaster = loadMasterAuthConfig();
          if (
            !localMaster ||
            (cloudMaster.updatedAtIso || '') >= (localMaster.updatedAtIso || '')
          ) {
            const savedMaster = saveMasterAuthConfig(cloudMaster);
            if (savedMaster) {
              setMasterAuthConfig(savedMaster);
            }
          }
          setMasterCloudSyncStatus('synced');
        }

        if (result.settings) {
          savePreparedByStorage(result.settings.preparedBy);
          saveCustomDisposalsList(result.settings.savedCustomDisposals);
          saveHiddenQuickEditDisposals(result.settings.hiddenQuickEditDisposals);
          if (Array.isArray(result.settings.loginHistory) && result.settings.loginHistory.length > 0) {
            const mergedHistory = mergeLoginHistoryLists(
              result.settings.loginHistory,
              loadLoginHistory()
            );
            saveLoginHistoryList(mergedHistory);
            setLoginHistory(mergedHistory);
          }
          if (typeof result.settings.appNotice === 'string') {
            saveAppNoticeStorage(result.settings.appNotice);
            setAppNotice(result.settings.appNotice);
          }
          if (Array.isArray(result.settings.wings) && result.settings.wings.length > 0) {
            const savedWings = saveWingsConfig(result.settings.wings);
            setWings(savedWings);
          }
          if (result.settings.rolePermissions) {
            const savedPerms = saveRolePermissions(result.settings.rolePermissions);
            setRolePermissions(savedPerms);
          }
          syncedSettingsHashRef.current = computeSettingsFingerprint(result.settings);
        }

        const effectiveWings = loadWingsConfig();
        fetchedCloudDatesRef.current.add(bootDateIso);

        let normalizedPrior: DayState | null = null;
        if (result.priorCloudDayState) {
          const priorCloud = applyMasterRosterToDayState(
            normalizeDayState(result.priorCloudDayState)
          );
          const localPriorRaw = localStorage.getItem(`night_count_state_${priorCloud.date}`);
          let localPriorTs = 0;
          if (localPriorRaw) {
            try {
              localPriorTs = Number(JSON.parse(localPriorRaw)?.lastUpdatedAt) || 0;
            } catch {
              localPriorTs = 0;
            }
          }
          if (!localPriorRaw || (priorCloud.lastUpdatedAt || 0) >= localPriorTs) {
            normalizedPrior = priorCloud;
            saveDayState(normalizedPrior);
            syncedDayHashesRef.current.set(
              normalizedPrior.date,
              computeDayFingerprint(normalizedPrior)
            );
          } else {
            normalizedPrior = loadDayState(priorCloud.date);
          }
        }

        if (result.dayState) {
          const baseCloud = applyMasterRosterToDayState(normalizeDayState(result.dayState));
          const localBootRaw = localStorage.getItem(`night_count_state_${baseCloud.date}`);
          let localBootTs = 0;
          if (localBootRaw) {
            try {
              localBootTs = Number(JSON.parse(localBootRaw)?.lastUpdatedAt) || 0;
            } catch {
              localBootTs = 0;
            }
          }
          const cloudIsNewerOrEqual =
            !localBootRaw ||
            !localBootTs ||
            (baseCloud.lastUpdatedAt || 0) >= localBootTs;

          if (cloudIsNewerOrEqual && !userEditedDatesRef.current.has(baseCloud.date)) {
            const carriedCloud = carryForwardPriorUnitRows(baseCloud, normalizedPrior);
            const normalizedCloud = ensureDayStateHasConfiguredUnits(
              {
                ...carriedCloud,
                consolidatedUnits: syncConsolidated155Row(
                  carriedCloud.consolidatedUnits,
                  carriedCloud
                ),
              },
              effectiveWings
            );
            if (result.settings) {
              normalizedCloud.preparedBy = result.settings.preparedBy;
              normalizedCloud.savedCustomDisposals = result.settings.savedCustomDisposals;
            }
            saveDayState(normalizedCloud);
            syncedDayHashesRef.current.set(
              normalizedCloud.date,
              computeDayFingerprint(baseCloud)
            );
            setDayState((curr) =>
              curr.date === normalizedCloud.date ? normalizedCloud : curr
            );
          } else if (localBootRaw) {
            const newerLocal = ensureDayStateHasConfiguredUnits(
              loadDayState(baseCloud.date, normalizedPrior ?? undefined),
              effectiveWings
            );
            dirtyDaysRef.current.set(newerLocal.date, newerLocal);
            scheduleCloudUpload();
            setDayState((curr) => (curr.date === newerLocal.date ? newerLocal : curr));
          }
        } else if (normalizedPrior) {
          if (!userEditedDatesRef.current.has(bootDateIso)) {
            const inheritedFromCloud = ensureDayStateHasConfiguredUnits(
              loadDayState(bootDateIso, normalizedPrior),
              effectiveWings
            );
            if (result.settings) {
              inheritedFromCloud.preparedBy = result.settings.preparedBy;
              inheritedFromCloud.savedCustomDisposals = result.settings.savedCustomDisposals;
            }
            syncedDayHashesRef.current.set(
              bootDateIso,
              computeDayFingerprint(inheritedFromCloud)
            );
            setDayState((curr) =>
              curr.date === bootDateIso ? inheritedFromCloud : curr
            );
          }
        }
      } catch (err) {
        console.error('Initial Cloud download failed:', err);
      }
    })();

    return () => {
      cancelled = true;
      unsubscribeAuth();
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', handleVisibilityOrHide);
      window.removeEventListener('online', handleOnline);
      if (uploadTimerRef.current !== null) {
        window.clearTimeout(uploadTimerRef.current);
      }
    };
  }, [flushCloudUploads, initialPrefs.dateIso, scheduleCloudUpload]);

  const switchToDate = (nextDateIso: string) => {
    if (!nextDateIso || nextDateIso === dateIso) return;
    const currentDay = dayStateRef.current;
    const nextState = loadDayState(nextDateIso, currentDay);
    if (!syncedDayHashesRef.current.has(nextDateIso) && !dirtyDaysRef.current.has(nextDateIso)) {
      syncedDayHashesRef.current.set(nextDateIso, computeDayFingerprint(nextState));
    }
    setDateIso(nextDateIso);
    setDayState(nextState);
    window.scrollTo({ top: 0, behavior: 'auto' });

    // Fetch target date from Cloud if not yet downloaded in this session and not locally edited
    if (!fetchedCloudDatesRef.current.has(nextDateIso) && !dirtyDaysRef.current.has(nextDateIso)) {
      fetchedCloudDatesRef.current.add(nextDateIso);
      void downloadDayFromCloud(nextDateIso)
        .then((cloudDay) => {
          if (!cloudDay || userEditedDatesRef.current.has(nextDateIso)) return;
          const localRaw = localStorage.getItem(`night_count_state_${nextDateIso}`);
          let localTs = 0;
          if (localRaw) {
            try {
              localTs = Number(JSON.parse(localRaw)?.lastUpdatedAt) || 0;
            } catch {
              localTs = 0;
            }
          }
          if (localRaw && localTs > 0 && (cloudDay.lastUpdatedAt || 0) < localTs) {
            // Local version is newer than Cloud; push local to Cloud instead of overwriting!
            const localState = loadDayState(nextDateIso, dayState);
            markDayChangedForCloud(localState);
            return;
          }
          const baseCloud = applyMasterRosterToDayState(normalizeDayState(cloudDay));
          const carriedCloud = carryForwardPriorUnitRows(baseCloud, dayState);
          const normalizedCloud: DayState = {
            ...carriedCloud,
            consolidatedUnits: syncConsolidated155Row(
              carriedCloud.consolidatedUnits,
              carriedCloud
            ),
          };
          saveDayState(normalizedCloud);
          syncedDayHashesRef.current.set(
            nextDateIso,
            computeDayFingerprint(baseCloud)
          );
          setDayState((curr) => (curr.date === nextDateIso ? normalizedCloud : curr));
        })
        .catch((err) => {
          console.error('Failed to download date from Cloud:', err);
        });
    }
  };

  // Persist dayState when updated, record State Update Log, sync unit rows, propagate roster/prior-day changes, and upload to Cloud
  const updateAndSaveState = (
    updater: (prev: DayState) => DayState,
    logMeta?: {
      area: StateUpdateLogEntry['area'];
      unitName: string;
      action: string;
    },
    options?: {
      forceNominalUnit?: string;
      syncRoster?: boolean;
      deletedAirman?: { id?: string; bdNo?: string };
    }
  ) => {
    if (isGuestSession) return;
    setDayState((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      const syncedUnits = syncConsolidated155Row(
        next.consolidatedUnits,
        next,
        options?.forceNominalUnit
      );
      let nextLogs = next.updateLogs ?? prev.updateLogs ?? [];
      const operator = verifiedOperatorRef.current;
      if (logMeta && operator) {
        const entry = createStateUpdateLog(
          next.date,
          logMeta.area,
          logMeta.unitName,
          logMeta.action,
          operator
        );
        nextLogs = [...nextLogs, entry].slice(-500);
      }
      const now = Date.now();
      const fullySynced: DayState = {
        ...next,
        consolidatedUnits: syncedUnits,
        updateLogs: nextLogs,
        lastUpdatedAt: now,
      };
      saveDayState(fullySynced);
      if (options?.syncRoster) {
        const rosterDays = syncRosterChangeAcrossStorage(fullySynced, options.deletedAirman);
        rosterDays.forEach((d) => markDayChangedForCloud(d));
      }
      const propagatedLaterDays = propagatePriorDayUpdateToLaterDays(fullySynced);
      propagatedLaterDays.forEach((d) => markDayChangedForCloud(d));
      markDayChangedForCloud(fullySynced);
      return fullySynced;
    });
  };

  const handleTabChange = (tab: string, wingId?: string) => {
    setActiveTab(tab);
    const matchingWing = wings.find((w) => w.name === tab || (wingId && w.id === wingId));
    if (matchingWing) {
      setActiveWingId(matchingWing.id);
    } else {
      const parentWing = wings.find((w) =>
        w.units.some((u) => u.toLowerCase() === tab.toLowerCase())
      );
      if (parentWing) setActiveWingId(parentWing.id);
    }
    if (wings.some((w) => w.name === tab)) {
      setWingSubTab('consolidated');
    } else {
      setUnitSubTab('state');
    }
  };

  const handlePrevDate = () => {
    switchToDate(shiftDate(dateIso, -1));
  };

  const handleNextDate = () => {
    switchToDate(shiftDate(dateIso, 1));
  };

  const handleDateChange = (newDateIso: string) => {
    switchToDate(newDateIso);
  };

  const currentRole: UserRole | 'GUEST' = isMasterSession
    ? 'OWNER'
    : verifiedOperator
      ? getUserRoleByBd(dayState, verifiedOperator.bdNo)
      : 'GUEST';
  const actorRole: UserRole | 'GUEST' | 'MASTER' = isMasterSession ? 'MASTER' : currentRole;
  const canView = (key: RolePermissionKey): boolean =>
    hasRolePermission(currentRole, key, rolePermissions);
  const canManage = (key: RolePermissionKey): boolean =>
    !isGuestSession && canManageRolePermission(currentRole, key, rolePermissions);

  const loggedInUserUnit = React.useMemo(() => {
    if (!verifiedOperator) return null;
    const match = findExistingBdConflict(dayState, verifiedOperator.bdNo);
    if (match?.unit) return match.unit;
    const logs = dayState.updateLogs || [];
    for (let i = logs.length - 1; i >= 0; i -= 1) {
      if (logs[i]?.operator?.bdNo?.trim() === verifiedOperator.bdNo.trim() && logs[i].unitName) {
        return logs[i].unitName;
      }
    }
    return null;
  }, [dayState, verifiedOperator]);

  const isWingAdmin = currentRole === 'ADMIN' && Boolean(loggedInUserUnit);
  const isRestrictedUser = currentRole === 'USER' && Boolean(loggedInUserUnit);
  const isWingScopedRole = isWingAdmin || isRestrictedUser;

  const visibleWings = React.useMemo(() => {
    if (!isWingScopedRole || !loggedInUserUnit) return wings;
    const parentWing = wings.find((w) =>
      w.units.some((u) => u.toLowerCase() === loggedInUserUnit.toLowerCase())
    );
    if (parentWing) {
      return [parentWing];
    }
    const fallbackWing = wings[0];
    return [
      {
        id: fallbackWing?.id || 'user-wing',
        name: fallbackWing?.name || 'Flying Wing',
        shortName: fallbackWing?.shortName || 'FLG WG',
        units: [loggedInUserUnit],
        preparedBy: fallbackWing?.preparedBy,
      },
    ];
  }, [isWingScopedRole, loggedInUserUnit, wings]);

  const userCanonicalUnit = React.useMemo(() => {
    if (!loggedInUserUnit) return null;
    const userWing = visibleWings[0];
    return (
      userWing?.units.find((u) => u.toLowerCase() === loggedInUserUnit.toLowerCase()) ||
      loggedInUserUnit
    );
  }, [loggedInUserUnit, visibleWings]);

  useEffect(() => {
    if (!isWingScopedRole || !userCanonicalUnit || visibleWings.length === 0) return;
    const userWing = visibleWings[0];
    const isAllowedTab = isWingAdmin
      ? activeTab.toLowerCase() === userWing.name.toLowerCase() ||
        userWing.units.some((u) => u.toLowerCase() === activeTab.toLowerCase())
      : activeTab.toLowerCase() === userWing.name.toLowerCase() ||
        activeTab.toLowerCase() === userCanonicalUnit.toLowerCase();

    if (!isAllowedTab) {
      setActiveWingId(userWing.id);
      setActiveTab(userCanonicalUnit);
      setUnitSubTab('state');
      setWingSubTab('consolidated');
    } else if (activeWingId !== userWing.id) {
      setActiveWingId(userWing.id);
    }
  }, [
    isWingScopedRole,
    isWingAdmin,
    userCanonicalUnit,
    visibleWings,
    activeTab,
    activeWingId,
  ]);

  const guestDisplayDayState: DayState = React.useMemo(
    () => ({
      date: dayState.date,
      formattedDisplayDate: dayState.formattedDisplayDate,
      preparedBy: INITIAL_PREPARED_BY,
      airmen155: [],
      unitAirmen: {},
      disposals: [],
      consolidatedUnits: wings.flatMap((w) => w.units).map((u) => createBlankUnitRow(u)),
      customRemarks: '',
      unitRemarks: {},
      savedCustomDisposals: [],
      updateLogs: [],
      rosterVersion: dayState.rosterVersion,
    }),
    [dayState.date, dayState.formattedDisplayDate, dayState.rosterVersion, wings]
  );
  const viewDayState = isGuestSession ? guestDisplayDayState : dayState;

  const activeWing = visibleWings.find((w) => w.id === activeWingId) || visibleWings[0];
  const activeWingPreparedBy = isGuestSession
    ? INITIAL_PREPARED_BY
    : getWingPreparedBy(activeWing, dayState.preparedBy);
  const isWingView = visibleWings.some((w) => w.name === activeTab);
  const activeUnitName = isWingView
    ? userCanonicalUnit || visibleWings[0]?.units[0] || '155 UASU BAF'
    : activeTab;

  const canEditUnitNominalRoll = React.useCallback(
    (unitName: string): boolean => {
      if (isGuestSession) return false;
      if (!isWingScopedRole || !userCanonicalUnit) return true;
      return unitName.trim().toLowerCase() === userCanonicalUnit.trim().toLowerCase();
    },
    [isGuestSession, isWingScopedRole, userCanonicalUnit]
  );

  const canQuickEditWingUnit = React.useCallback(
    (unitName: string): boolean => {
      if (isGuestSession) return false;
      if (isRestrictedUser) return false;
      if (isWingAdmin) {
        return activeWing.units.some(
          (u) => u.toLowerCase() === unitName.trim().toLowerCase()
        );
      }
      return true;
    },
    [activeWing.units, isGuestSession, isRestrictedUser, isWingAdmin]
  );

  const isOwnOfficeUnit = canEditUnitNominalRoll(activeUnitName);

  // Automatically redirect away from a hidden Sidebar menu to an allowed one
  useEffect(() => {
    const overviewAllowed = hasRolePermission(currentRole, 'menuOverview', rolePermissions);
    const squadronsAllowed = hasRolePermission(currentRole, 'menuSquadrons', rolePermissions);
    if (isWingView && !overviewAllowed && squadronsAllowed) {
      const targetUnit = userCanonicalUnit || activeWing?.units[0];
      if (targetUnit && targetUnit !== activeTab) {
        setActiveTab(targetUnit);
        setUnitSubTab('state');
      }
    } else if (!isWingView && !squadronsAllowed && overviewAllowed && activeWing) {
      if (activeTab !== activeWing.name) {
        setActiveTab(activeWing.name);
        setWingSubTab('consolidated');
      }
    }
  }, [
    currentRole,
    rolePermissions,
    isWingView,
    userCanonicalUnit,
    activeWing,
    activeTab,
  ]);

  const getSavedAirmanDisposal = React.useCallback(
    (state: DayState, unitName: string, airmanId: string): string => {
      const rec = state.disposals.find(
        (d) => d.unit === unitName && d.airmanId === airmanId
      );
      if (rec) {
        const val = (rec.detail || rec.displayCategory || '').trim();
        return !val || val === '-' || val.toUpperCase() === 'P' ? 'P' : val;
      }
      const airman = getUnitAirmen(state, unitName).find((a) => a.id === airmanId);
      const duty = (airman?.currentDuty || '').trim();
      return !duty || duty === '-' || duty.toUpperCase() === 'P' ? 'P' : duty;
    },
    []
  );

  // Stage a single Airman disposal locally in Nominal Roll (committed only when Save is clicked)
  const handleStageAirmanDisposal = (airmanId: string, disposalVal: string) => {
    if (
      (!canManage('manageNominalRoll') && !canManage('editUnitDisposals')) ||
      !canEditUnitNominalRoll(activeUnitName)
    ) {
      return;
    }
    const rawTrimmed = disposalVal.trim();
    const cleanVal =
      !rawTrimmed || rawTrimmed === '-' || rawTrimmed.toUpperCase() === 'P' ? 'P' : rawTrimmed;
    const savedVal = getSavedAirmanDisposal(dayStateRef.current, activeUnitName, airmanId);

    setPendingNominalDisposals((prev) => {
      const next = { ...prev };
      if (cleanVal === savedVal) {
        delete next[airmanId];
      } else {
        next[airmanId] = cleanVal;
      }
      return next;
    });
  };

  // Stage Clear (Reset to P) for all active disposals in Nominal Roll
  const handleStageClearAllDisposals = (airmanIds: string[]) => {
    if (
      (!canManage('manageNominalRoll') && !canManage('editUnitDisposals')) ||
      !canEditUnitNominalRoll(activeUnitName)
    ) {
      return;
    }
    const currentDay = dayStateRef.current;
    setPendingNominalDisposals((prev) => {
      const next = { ...prev };
      airmanIds.forEach((id) => {
        const savedVal = getSavedAirmanDisposal(currentDay, activeUnitName, id);
        if (savedVal !== 'P') {
          next[id] = 'P';
        } else {
          delete next[id];
        }
      });
      return next;
    });
  };

  const handleDiscardPendingDisposals = () => {
    setPendingNominalDisposals({});
  };

  // Commit all staged Nominal Roll disposal changes at once
  const commitPendingNominalDisposals = (onAfterSave?: () => void) => {
    if (
      isGuestSession ||
      (!canManage('manageNominalRoll') && !canManage('editUnitDisposals')) ||
      !canEditUnitNominalRoll(activeUnitName)
    ) {
      return;
    }

    const entries = Object.entries(pendingNominalDisposals);
    if (entries.length === 0) {
      onAfterSave?.();
      return;
    }

    const prev = dayStateRef.current;
    const targetUnit = activeUnitName;
    const pendingMap = new Map<string, string>(entries);
    const currentUnitAirmen = getUnitAirmen(prev, targetUnit);

    let updatedDisposals = [...prev.disposals];
    let nextSavedCustom = prev.savedCustomDisposals ?? loadSavedCustomDisposals();
    let customListChanged = false;
    const changeSummaries: string[] = [];

    entries.forEach(([airmanId, nextVal]) => {
      const airman = currentUnitAirmen.find((a) => a.id === airmanId);
      if (!airman) return;
      const label = `${airman.rank} ${airman.name}`;
      const isPresent = !nextVal || nextVal === '-' || nextVal.toUpperCase() === 'P';

      if (isPresent) {
        updatedDisposals = updatedDisposals.filter((d) => d.airmanId !== airmanId);
        changeSummaries.push(`${label} → P`);
      } else {
        const dispOpt = DISPOSAL_OPTIONS.find((o) => o.value === nextVal);
        const category = dispOpt ? dispOpt.category : 'custom';
        const isDet = category === 'detTdy';
        const existingIdx = updatedDisposals.findIndex((d) => d.airmanId === airmanId);
        const newRecord: DisposalRecord = {
          id:
            existingIdx >= 0
              ? updatedDisposals[existingIdx].id
              : `disp-${Date.now()}-${airmanId}`,
          airmanId: airman.id,
          rank: airman.rank,
          name: airman.name,
          unit: targetUnit,
          category,
          displayCategory: nextVal,
          detail: nextVal,
          date: prev.date,
          period: isDet ? 'Temporary' : 'Night',
        };
        if (existingIdx >= 0) {
          updatedDisposals[existingIdx] = newRecord;
        } else {
          updatedDisposals.push(newRecord);
        }

        const trimmedCustom = nextVal.trim();
        if (
          category === 'custom' &&
          trimmedCustom &&
          !nextSavedCustom.some((c) => c.toLowerCase() === trimmedCustom.toLowerCase())
        ) {
          nextSavedCustom = [...nextSavedCustom, trimmedCustom];
          customListChanged = true;
        }
        changeSummaries.push(`${label} → ${nextVal}`);
      }
    });

    const updatedAirmen = currentUnitAirmen.map((a) => {
      if (!pendingMap.has(a.id)) return a;
      const nextVal = pendingMap.get(a.id)!;
      const isPresent = !nextVal || nextVal === '-' || nextVal.toUpperCase() === 'P';
      if (isPresent) {
        return { ...a, status: 'on_parade' as const, currentDuty: undefined };
      }
      const dispOpt = DISPOSAL_OPTIONS.find((o) => o.value === nextVal);
      const isDet = dispOpt?.category === 'detTdy';
      return {
        ...a,
        status: (isDet ? 'detached' : 'duty') as Airman['status'],
        currentDuty: nextVal,
      };
    });

    if (customListChanged) {
      saveCustomDisposalsList(nextSavedCustom);
      markSettingsChangedForCloud(prev.preparedBy, nextSavedCustom);
    }

    const withUpdatedUnit = setUnitAirmen(
      {
        ...prev,
        disposals: updatedDisposals,
        savedCustomDisposals: nextSavedCustom,
      },
      targetUnit,
      updatedAirmen
    );

    const syncedUnits = syncConsolidated155Row(
      withUpdatedUnit.consolidatedUnits,
      withUpdatedUnit,
      targetUnit
    );
    let nextLogs = prev.updateLogs ?? [];
    const operator = verifiedOperatorRef.current;
    if (operator && changeSummaries.length > 0) {
      const actionText =
        changeSummaries.length === 1
          ? `Updated disposal: ${changeSummaries[0]}`
          : `Saved ${changeSummaries.length} disposal updates: ${changeSummaries.slice(0, 4).join('; ')}${
              changeSummaries.length > 4 ? ` (+${changeSummaries.length - 4} more)` : ''
            }`;
      const entry = createStateUpdateLog(
        withUpdatedUnit.date,
        'Nominal Roll',
        targetUnit,
        actionText,
        operator
      );
      nextLogs = [...nextLogs, entry].slice(-500);
    }

    const fullySynced: DayState = {
      ...withUpdatedUnit,
      consolidatedUnits: syncedUnits,
      updateLogs: nextLogs,
      lastUpdatedAt: Date.now(),
    };

    saveDayState(fullySynced);
    dayStateRef.current = fullySynced;
    setDayState(fullySynced);
    const propagatedLaterDays = propagatePriorDayUpdateToLaterDays(fullySynced);
    propagatedLaterDays.forEach((d) => markDayChangedForCloud(d));
    markDayChangedForCloud(fullySynced);
    setPendingNominalDisposals({});

    if (onAfterSave) {
      onAfterSave();
    }
  };

  // Intercept navigation when Nominal Roll has unsaved disposal changes
  const guardNominalRollNavigation = (action: () => void) => {
    if (!isGuestSession && Object.keys(pendingNominalDisposals).length > 0) {
      setUnsavedNavPrompt({ onProceed: action });
      return;
    }
    action();
  };

  // Add a custom disposal name persistently
  const handleAddCustomDisposal = (customName: string) => {
    const trimmed = customName.trim();
    if (!trimmed) return;
    updateAndSaveState(
      (prev) => {
        const prevSavedCustom = prev.savedCustomDisposals ?? loadSavedCustomDisposals();
        if (prevSavedCustom.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
          return prev;
        }
        const nextSavedCustom = [...prevSavedCustom, trimmed];
        saveCustomDisposalsList(nextSavedCustom);
        markSettingsChangedForCloud(prev.preparedBy, nextSavedCustom);
        return {
          ...prev,
          savedCustomDisposals: nextSavedCustom,
        };
      },
      {
        area: 'Custom Disposal',
        unitName: activeWing.name,
        action: `Added custom disposal "${trimmed}"`,
      }
    );
  };

  // Delete a saved custom disposal manually via Cross button
  const handleDeleteCustomDisposal = (customName: string) => {
    updateAndSaveState(
      (prev) => {
        const targetLower = customName.trim().toLowerCase();
        const prevSavedCustom = prev.savedCustomDisposals ?? loadSavedCustomDisposals();
        const nextSavedCustom = prevSavedCustom.filter((c) => c.toLowerCase() !== targetLower);
        saveCustomDisposalsList(nextSavedCustom);
        markSettingsChangedForCloud(prev.preparedBy, nextSavedCustom);

        const affectedAirmanIds = new Set(
          prev.disposals
            .filter(
              (d) =>
                d.category === 'custom' &&
                (d.detail || d.displayCategory || '').trim().toLowerCase() === targetLower
            )
            .map((d) => d.airmanId)
            .filter(Boolean)
        );

        const updatedDisposals = prev.disposals.filter(
          (d) =>
            !(
              d.category === 'custom' &&
              (d.detail || d.displayCategory || '').trim().toLowerCase() === targetLower
            )
        );

        const resetAirmenList = (list: Airman[]) =>
          list.map((a) =>
            affectedAirmanIds.has(a.id)
              ? { ...a, status: 'on_parade' as const, currentDuty: undefined }
              : a
          );

        const nextUnitAirmen: Record<string, Airman[]> = {};
        if (prev.unitAirmen) {
          Object.entries(prev.unitAirmen).forEach(([u, list]) => {
            nextUnitAirmen[u] = resetAirmenList(list);
          });
        }

        const nextConsolidatedUnits = prev.consolidatedUnits.map((u) => {
          if (!u.customDisposals && !u.disposalCounts) return u;
          const nextCustom = u.customDisposals ? { ...u.customDisposals } : undefined;
          const nextCounts = u.disposalCounts ? { ...u.disposalCounts } : undefined;
          if (nextCustom) {
            Object.keys(nextCustom).forEach((k) => {
              if (k.trim().toLowerCase() === targetLower) delete nextCustom[k];
            });
          }
          if (nextCounts) {
            Object.keys(nextCounts).forEach((k) => {
              if (k.trim().toLowerCase() === targetLower) delete nextCounts[k];
            });
          }
          return { ...u, customDisposals: nextCustom, disposalCounts: nextCounts };
        });

        return {
          ...prev,
          savedCustomDisposals: nextSavedCustom,
          disposals: updatedDisposals,
          airmen155: resetAirmenList(prev.airmen155),
          unitAirmen: nextUnitAirmen,
          consolidatedUnits: nextConsolidatedUnits,
        };
      },
      {
        area: 'Custom Disposal',
        unitName: isWingView ? activeWing.name : activeUnitName,
        action: `Deleted custom disposal "${customName.trim()}"`,
      }
    );
  };

  // Remove Disposal Handler
  const handleRemoveDisposal = (disposalId: string) => {
    const dispTarget = dayState.disposals.find((d) => d.id === disposalId);
    const targetUnit = dispTarget?.unit || activeUnitName;
    if (!canManage('editUnitDisposals') || !canEditUnitNominalRoll(targetUnit)) return;
    updateAndSaveState(
      (prev) => {
        const dispToRemove = prev.disposals.find((d) => d.id === disposalId);
        const filteredDisposals = prev.disposals.filter((d) => d.id !== disposalId);

        if (dispToRemove && dispToRemove.airmanId) {
          const unit = dispToRemove.unit || activeUnitName;
          const updatedList = getUnitAirmen(prev, unit).map((a) =>
            a.id === dispToRemove.airmanId
              ? { ...a, status: 'on_parade' as const, currentDuty: undefined }
              : a
          );
          return setUnitAirmen({ ...prev, disposals: filteredDisposals }, unit, updatedList);
        }

        return {
          ...prev,
          disposals: filteredDisposals,
        };
      },
      {
        area: 'Unit State',
        unitName: dispTarget?.unit || activeUnitName,
        action: dispTarget
          ? `Removed disposal (${dispTarget.displayCategory || dispTarget.detail}) for ${dispTarget.rank} ${dispTarget.name}`
          : 'Removed disposal record',
      },
      {
        forceNominalUnit: targetUnit,
      }
    );
  };

  // Quick toggle parade status
  const handleToggleAirmanParade = (airmanId: string) => {
    if (!canManage('editUnitDisposals') || !canEditUnitNominalRoll(activeUnitName)) return;
    const targetAirman = getUnitAirmen(dayState, activeUnitName).find((a) => a.id === airmanId);
    updateAndSaveState(
      (prev) => {
        const currentUnitAirmen = getUnitAirmen(prev, activeUnitName);
        const airman = currentUnitAirmen.find((a) => a.id === airmanId);
        if (!airman) return prev;

        if (airman.status === 'on_parade') {
          const newDisp: DisposalRecord = {
            id: `disp-${Date.now()}`,
            airmanId: airman.id,
            rank: airman.rank,
            name: airman.name,
            unit: activeUnitName,
            category: 'officeDuty',
            displayCategory: 'Office Duty',
            detail: 'Office Duty',
            date: prev.date,
            period: 'Night',
          };
          const updatedList = currentUnitAirmen.map((a) =>
            a.id === airmanId ? { ...a, status: 'duty' as const, currentDuty: 'Office Duty' } : a
          );
          return setUnitAirmen(
            { ...prev, disposals: [...prev.disposals, newDisp] },
            activeUnitName,
            updatedList
          );
        } else {
          const updatedList = currentUnitAirmen.map((a) =>
            a.id === airmanId ? { ...a, status: 'on_parade' as const, currentDuty: undefined } : a
          );
          return setUnitAirmen(
            { ...prev, disposals: prev.disposals.filter((d) => d.airmanId !== airmanId) },
            activeUnitName,
            updatedList
          );
        }
      },
      {
        area: 'Unit State',
        unitName: activeUnitName,
        action: targetAirman
          ? `Toggled parade status for ${targetAirman.rank} ${targetAirman.name}`
          : 'Toggled parade status',
      },
      {
        forceNominalUnit: activeUnitName,
      }
    );
  };

  // Add new airman to active unit roster (maintaining Rank & BD seniority & cross-unit BD uniqueness)
  const handleAddAirmanToRoster = (newAirmanData: Omit<Airman, 'id'>) => {
    const targetUnit = newAirmanData.unit || activeUnitName;
    if (!canManage('manageNominalRoll') || !canEditUnitNominalRoll(targetUnit)) return;
    updateAndSaveState(
      (prev) => {
        if (newAirmanData.bdNo && findExistingBdConflict(prev, newAirmanData.bdNo)) {
          return prev;
        }
        const currentList = getUnitAirmen(prev, targetUnit);
        const updatedList = sortAirmenBySeniority([
          ...currentList,
          {
            ...newAirmanData,
            unit: targetUnit,
            id: `airman-${Date.now()}`,
          },
        ]);
        return setUnitAirmen(prev, targetUnit, updatedList);
      },
      {
        area: 'Nominal Roll',
        unitName: targetUnit,
        action: `Added airman ${newAirmanData.rank} ${newAirmanData.name} (BD ${newAirmanData.bdNo || '-'})`,
      },
      {
        forceNominalUnit: targetUnit,
        syncRoster: true,
      }
    );
  };

  // Bulk add multiple airmen to active unit roster (maintaining Rank & BD seniority & cross-unit BD uniqueness)
  const handleAddAirmenBulk = (newAirmenList: Omit<Airman, 'id'>[]) => {
    if (newAirmenList.length === 0) return;
    const targetUnit = newAirmenList[0].unit || activeUnitName;
    if (!canManage('manageNominalRoll') || !canEditUnitNominalRoll(targetUnit)) return;
    updateAndSaveState(
      (prev) => {
        const currentList = getUnitAirmen(prev, targetUnit);
        const existingGlobalBds = getAllExistingBdUnitMap(prev);
        const seenBatch = new Set<string>();
        const baseTime = Date.now();
        const created: Airman[] = [];

        newAirmenList.forEach((item, idx) => {
          const cleanBd = (item.bdNo || '').trim();
          if (!cleanBd || existingGlobalBds.has(cleanBd) || seenBatch.has(cleanBd)) {
            return;
          }
          seenBatch.add(cleanBd);
          created.push({
            ...item,
            bdNo: cleanBd,
            unit: item.unit || targetUnit,
            id: `airman-${baseTime}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          });
        });

        if (created.length === 0) return prev;
        const mergedSorted = sortAirmenBySeniority([...currentList, ...created]);
        return setUnitAirmen(prev, targetUnit, mergedSorted);
      },
      {
        area: 'Nominal Roll',
        unitName: targetUnit,
        action: `Imported ${newAirmenList.length} airmen to Nominal Roll`,
      },
      {
        forceNominalUnit: targetUnit,
        syncRoster: true,
      }
    );
  };

  // Update Prepared By (independent per Wing)
  const handleSavePreparedBy = (updated: PreparedByInfo) => {
    if (!canManage('editPreparedBy')) return;
    const targetWingId = activeWing.id;
    const isFlyingWingTarget = targetWingId === 'flying-wing';
    const nextWings = saveWingsConfig(
      wings.map((w) => (w.id === targetWingId ? { ...w, preparedBy: updated } : w))
    );
    setWings(nextWings);
    if (isFlyingWingTarget) {
      savePreparedByStorage(updated);
    }
    updateAndSaveState(
      (prev) => {
        const customList = prev.savedCustomDisposals ?? loadSavedCustomDisposals();
        const nextRootPreparedBy = isFlyingWingTarget ? updated : prev.preparedBy;
        markSettingsChangedForCloud(nextRootPreparedBy, customList, { wings: nextWings });
        return isFlyingWingTarget
          ? {
              ...prev,
              preparedBy: updated,
            }
          : prev;
      },
      {
        area: 'Prepared By',
        unitName: activeWing.name,
        action: `Updated Prepared By signature (${updated.rank} ${updated.name})`,
      }
    );
    void flushCloudUploads();
  };

  // Update unit remarks (live typing, logged on blur via handleCommitRemarks)
  const handleUpdateRemarks = (remarks: string) => {
    if (!canManage('editUnitDisposals') || !canEditUnitNominalRoll(activeUnitName)) return;
    updateAndSaveState((prev) => {
      const next = setUnitRemarks(prev, activeUnitName, remarks);
      return {
        ...next,
        consolidatedUnits: next.consolidatedUnits.map((u) =>
          u.sqnUnit.toLowerCase() === activeUnitName.toLowerCase()
            ? { ...u, rmks: remarks }
            : u
        ),
      };
    });
  };

  const handleCommitRemarks = (remarks: string) => {
    if (!canManage('editUnitDisposals') || !canEditUnitNominalRoll(activeUnitName)) return;
    updateAndSaveState(
      (prev) => {
        const next = setUnitRemarks(prev, activeUnitName, remarks);
        return {
          ...next,
          consolidatedUnits: next.consolidatedUnits.map((u) =>
            u.sqnUnit.toLowerCase() === activeUnitName.toLowerCase()
              ? { ...u, rmks: remarks }
              : u
          ),
        };
      },
      {
        area: 'Unit State',
        unitName: activeUnitName,
        action: `Updated unit remarks to "${remarks.trim() || 'Nil'}"`,
      }
    );
  };

  // Delete or temporarily disable airman from active unit roster based on role hierarchy
  const handleDeleteAirman = (
    airmanId: string
  ): { outcome: 'removed' | 'disabled' | 'blocked'; message: string } => {
    if (!canManage('deleteNominalRollAirman') || !canEditUnitNominalRoll(activeUnitName)) {
      return { outcome: 'blocked', message: 'You do not have permission to remove personnel.' };
    }
    const targetAirman = getUnitAirmen(dayState, activeUnitName).find((a) => a.id === airmanId);
    if (!targetAirman) {
      return { outcome: 'blocked', message: 'Personnel record not found.' };
    }

    setPendingNominalDisposals((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, airmanId)) return prev;
      const next = { ...prev };
      delete next[airmanId];
      return next;
    });

    const targetRole = getAirmanEffectiveRole(targetAirman);
    if (isLowerRoleRemovingHigherRole(actorRole, targetAirman)) {
      const actorLabel = verifiedOperatorRef.current
        ? `${verifiedOperatorRef.current.rank} ${verifiedOperatorRef.current.name} (BD ${verifiedOperatorRef.current.bdNo})`
        : currentRole;
      const disabledAtIso = new Date().toISOString();
      updateAndSaveState(
        (prev) => {
          const updatedList = getUnitAirmen(prev, activeUnitName).map((a) =>
            a.id === airmanId
              ? {
                  ...a,
                  disabled: true,
                  disabledAt: disabledAtIso,
                  disabledBy: actorLabel,
                  disabledByRole: currentRole,
                  status: 'on_parade' as const,
                  currentDuty: undefined,
                }
              : a
          );
          return setUnitAirmen(
            { ...prev, disposals: prev.disposals.filter((d) => d.airmanId !== airmanId) },
            activeUnitName,
            updatedList
          );
        },
        {
          area: 'Nominal Roll',
          unitName: activeUnitName,
          action: `Temporarily disabled ${targetAirman.rank} ${targetAirman.name} (BD ${targetAirman.bdNo || '-'}, ${targetRole}) from Nominal Roll`,
        },
        {
          forceNominalUnit: activeUnitName,
          syncRoster: true,
        }
      );
      return {
        outcome: 'disabled',
        message: `${targetAirman.rank} ${targetAirman.name} (${targetRole}) was temporarily disabled instead of permanently removed because your role is ${currentRole}. A higher role or Master Controller can re-enable them.`,
      };
    }

    if (targetAirman.bdNo) {
      handleRemoveRecentUserId(targetAirman.bdNo);
    }

    updateAndSaveState(
      (prev) => {
        const updatedList = getUnitAirmen(prev, activeUnitName).filter((a) => a.id !== airmanId);
        return setUnitAirmen(
          { ...prev, disposals: prev.disposals.filter((d) => d.airmanId !== airmanId) },
          activeUnitName,
          updatedList
        );
      },
      {
        area: 'Nominal Roll',
        unitName: activeUnitName,
        action: `Removed airman ${targetAirman.rank} ${targetAirman.name} (BD ${targetAirman.bdNo || '-'}) from Nominal Roll & User Management`,
      },
      {
        forceNominalUnit: activeUnitName,
        syncRoster: true,
        deletedAirman: { id: airmanId, bdNo: targetAirman?.bdNo },
      }
    );
    return {
      outcome: 'removed',
      message: `Removed ${targetAirman.rank} ${targetAirman.name} from Nominal Roll & User Management.`,
    };
  };

  // Full airman update (from clicking row in Nominal Roll)
  const handleUpdateAirmanFull = (updatedAirman: Airman, disposalVal: string) => {
    const targetUnit = updatedAirman.unit || activeUnitName;
    if (!canManage('manageNominalRoll') || !canEditUnitNominalRoll(targetUnit)) return;
    updateAndSaveState(
      (prev) => {
        if (
          updatedAirman.bdNo &&
          findExistingBdConflict(prev, updatedAirman.bdNo, updatedAirman.id)
        ) {
          return prev;
        }
        const updatedAirmen = sortAirmenBySeniority(
          getUnitAirmen(prev, targetUnit).map((a) =>
            a.id === updatedAirman.id ? { ...updatedAirman } : a
          )
        );

        let updatedDisposals = prev.disposals.filter((d) => d.airmanId !== updatedAirman.id);

        if (disposalVal && disposalVal !== '-' && disposalVal !== 'P') {
          const dispOpt = DISPOSAL_OPTIONS.find((o) => o.value === disposalVal);
          const category = dispOpt ? dispOpt.category : 'custom';
          const isDet = category === 'detTdy';

          const newRecord: DisposalRecord = {
            id: `disp-${Date.now()}-${updatedAirman.id}`,
            airmanId: updatedAirman.id,
            rank: updatedAirman.rank,
            name: updatedAirman.name,
            unit: targetUnit,
            category,
            displayCategory: disposalVal,
            detail: disposalVal,
            date: prev.date,
            period: isDet ? 'Temporary' : 'Night',
          };
          updatedDisposals.push(newRecord);
        }

        return setUnitAirmen({ ...prev, disposals: updatedDisposals }, targetUnit, updatedAirmen);
      },
      {
        area: 'Nominal Roll',
        unitName: targetUnit,
        action: `Updated ${updatedAirman.rank} ${updatedAirman.name} (BD ${updatedAirman.bdNo || '-'}) → ${
          disposalVal && disposalVal !== '-' && disposalVal !== 'P' ? disposalVal : 'P (On Parade)'
        }`,
      },
      {
        forceNominalUnit: targetUnit,
        syncRoster: true,
      }
    );
  };

  // Update Squadron in Wing Consolidated State
  const handleUpdateSquadronRow = (updatedRow: UnitRowState) => {
    if (!canManage('editQuickSqnCount') || !canQuickEditWingUnit(updatedRow.sqnUnit)) return;
    const rowWing =
      wings.find((w) =>
        w.units.some((u) => u.toLowerCase() === updatedRow.sqnUnit.toLowerCase())
      ) || activeWing;
    updateAndSaveState(
      (prev) => ({
        ...prev,
        consolidatedUnits: prev.consolidatedUnits.map((u) =>
          u.sqnUnit === updatedRow.sqnUnit ? updatedRow : u
        ),
      }),
      {
        area: `Consolidated State : ${rowWing.shortName}`,
        unitName: updatedRow.sqnUnit,
        action: `Updated Sqn count (Total Str: ${updatedRow.totalStr}, Out Parade: ${updatedRow.totalOutParade}, On Parade: ${updatedRow.onParadeForecast})`,
      }
    );
  };

  const openSettingsModal = (tab: SettingsTabId = 'theme') => {
    if (!canView('accessSettings') && currentRole !== 'OWNER') return;
    setSettingsInitialTab(tab);
    setIsSettingsOpen(true);
  };

  const handleAddUnitToWing = (
    wingId: string,
    unitName: string
  ): { ok: boolean; error?: string } => {
    if (!canManage('manageWingsAndUnits')) {
      return { ok: false, error: 'Unit management is restricted for your role.' };
    }
    const cleanUnit = unitName.trim();
    if (!cleanUnit) return { ok: false, error: 'Sqn/Unit name is required.' };
    const duplicate = wings.some((w) =>
      w.units.some((u) => u.toLowerCase() === cleanUnit.toLowerCase())
    );
    if (duplicate) {
      return { ok: false, error: `Sqn/Unit "${cleanUnit}" already exists.` };
    }

    const nextWings = saveWingsConfig(
      wings.map((w) => (w.id === wingId ? { ...w, units: [...w.units, cleanUnit] } : w))
    );
    setWings(nextWings);

    // Ensure the newly added Squadron/Unit exists in dayState.consolidatedUnits
    updateAndSaveState(
      (prev) => {
        const exists = prev.consolidatedUnits.some(
          (u) => u.sqnUnit.toLowerCase() === cleanUnit.toLowerCase()
        );
        if (exists) return prev;
        return {
          ...prev,
          consolidatedUnits: [...prev.consolidatedUnits, createBlankUnitRow(cleanUnit)],
        };
      },
      {
        area: 'Unit State',
        unitName: cleanUnit,
        action: `Added Sqn/Unit "${cleanUnit}"`,
      }
    );

    markSettingsChangedForCloud(
      dayState.preparedBy,
      dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
      { wings: nextWings }
    );
    void flushCloudUploads();
    return { ok: true };
  };

  const handleDeleteUnitFromWing = (wingId: string, unitName: string) => {
    if (!canManage('manageWingsAndUnits')) return;
    const nextWings = saveWingsConfig(
      wings.map((w) =>
        w.id === wingId
          ? { ...w, units: w.units.filter((u) => u.toLowerCase() !== unitName.toLowerCase()) }
          : w
      )
    );
    setWings(nextWings);
    if (activeTab.toLowerCase() === unitName.toLowerCase()) {
      setActiveWingId('flying-wing');
      setActiveTab('Flying Wing');
      setWingSubTab('consolidated');
    }
    markSettingsChangedForCloud(
      dayState.preparedBy,
      dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
      { wings: nextWings }
    );
    void flushCloudUploads();
  };

  const handleUpdateUnitConfig = (
    oldWingId: string,
    oldUnitName: string,
    newWingId: string,
    newUnitName: string
  ): { ok: boolean; error?: string } => {
    if (!canManage('manageWingsAndUnits')) {
      return { ok: false, error: 'Unit management is restricted for your role.' };
    }
    const cleanNewName = newUnitName.trim();
    if (!cleanNewName) {
      return { ok: false, error: 'Sqn/Unit name is required.' };
    }

    const isSameName = oldUnitName.toLowerCase() === cleanNewName.toLowerCase();
    if (!isSameName) {
      const duplicate = wings.some((w) =>
        w.units.some(
          (u) =>
            u.toLowerCase() !== oldUnitName.toLowerCase() &&
            u.toLowerCase() === cleanNewName.toLowerCase()
        )
      );
      if (duplicate) {
        return { ok: false, error: `Sqn/Unit "${cleanNewName}" already exists.` };
      }
    }

    const updatedWings = wings.map((w) => {
      if (oldWingId === newWingId) {
        if (w.id !== oldWingId) return w;
        return {
          ...w,
          units: w.units.map((u) =>
            u.toLowerCase() === oldUnitName.toLowerCase() ? cleanNewName : u
          ),
        };
      }
      if (w.id === oldWingId) {
        return {
          ...w,
          units: w.units.filter((u) => u.toLowerCase() !== oldUnitName.toLowerCase()),
        };
      }
      if (w.id === newWingId) {
        return {
          ...w,
          units: [...w.units.filter((u) => u.toLowerCase() !== cleanNewName.toLowerCase()), cleanNewName],
        };
      }
      return w;
    });

    const nextWings = saveWingsConfig(updatedWings);
    setWings(nextWings);

    if (activeTab.toLowerCase() === oldUnitName.toLowerCase()) {
      setActiveTab(cleanNewName);
      setActiveWingId(newWingId);
    }

    if (!isSameName) {
      updateAndSaveState(
        (prev) => {
          const oldAirmen = getUnitAirmen(prev, oldUnitName).map((a) => ({
            ...a,
            unit: cleanNewName,
          }));
          let nextState: DayState = setUnitAirmen(prev, cleanNewName, oldAirmen);
          if (oldUnitName === '155 UASU BAF') {
            nextState = { ...nextState, airmen155: [] };
          } else if (nextState.unitAirmen && oldUnitName in nextState.unitAirmen) {
            const nextMap = { ...nextState.unitAirmen };
            delete nextMap[oldUnitName];
            nextState = { ...nextState, unitAirmen: nextMap };
          }

          const oldRmks = getUnitRemarks(prev, oldUnitName);
          nextState = setUnitRemarks(nextState, cleanNewName, oldRmks);
          if (oldUnitName === '155 UASU BAF') {
            nextState = { ...nextState, customRemarks: '' };
          } else if (nextState.unitRemarks && oldUnitName in nextState.unitRemarks) {
            const nextRmksMap = { ...nextState.unitRemarks };
            delete nextRmksMap[oldUnitName];
            nextState = { ...nextState, unitRemarks: nextRmksMap };
          }

          nextState = {
            ...nextState,
            disposals: (nextState.disposals || []).map((d) =>
              d.unit.toLowerCase() === oldUnitName.toLowerCase()
                ? { ...d, unit: cleanNewName }
                : d
            ),
            consolidatedUnits: nextState.consolidatedUnits.map((row) =>
              row.sqnUnit.toLowerCase() === oldUnitName.toLowerCase()
                ? { ...row, sqnUnit: cleanNewName }
                : row
            ),
          };
          return nextState;
        },
        {
          area: 'Unit State',
          unitName: cleanNewName,
          action: `Updated Sqn/Unit "${oldUnitName}" to "${cleanNewName}"`,
        },
        {
          syncRoster: true,
        }
      );
    }

    markSettingsChangedForCloud(
      dayState.preparedBy,
      dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
      { wings: nextWings }
    );
    void flushCloudUploads();
    return { ok: true };
  };

  const handleDeleteAirmanByUnit = (
    unitName: string,
    airmanId: string
  ): { outcome: 'removed' | 'disabled' | 'blocked'; message: string } => {
    if (!isMasterSession && (!canManage('manageUsers') || !canEditUnitNominalRoll(unitName))) {
      return { outcome: 'blocked', message: 'You do not have permission to remove this user.' };
    }
    const targetAirman = getUnitAirmen(dayState, unitName).find((a) => a.id === airmanId);
    if (!targetAirman) {
      return { outcome: 'blocked', message: 'User record not found.' };
    }

    setPendingNominalDisposals((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, airmanId)) return prev;
      const next = { ...prev };
      delete next[airmanId];
      return next;
    });

    const targetRole = getAirmanEffectiveRole(targetAirman);
    if (isLowerRoleRemovingHigherRole(actorRole, targetAirman)) {
      const actorLabel = verifiedOperatorRef.current
        ? `${verifiedOperatorRef.current.rank} ${verifiedOperatorRef.current.name} (BD ${verifiedOperatorRef.current.bdNo})`
        : currentRole;
      const disabledAtIso = new Date().toISOString();
      updateAndSaveState(
        (prev) => {
          const updatedList = getUnitAirmen(prev, unitName).map((a) =>
            a.id === airmanId
              ? {
                  ...a,
                  disabled: true,
                  disabledAt: disabledAtIso,
                  disabledBy: actorLabel,
                  disabledByRole: currentRole,
                  status: 'on_parade' as const,
                  currentDuty: undefined,
                }
              : a
          );
          return setUnitAirmen(
            { ...prev, disposals: prev.disposals.filter((d) => d.airmanId !== airmanId) },
            unitName,
            updatedList
          );
        },
        {
          area: 'Nominal Roll',
          unitName,
          action: `Temporarily disabled ${targetAirman.rank} ${targetAirman.name} (BD ${targetAirman.bdNo || '-'}, ${targetRole})`,
        },
        {
          forceNominalUnit: unitName,
          syncRoster: true,
        }
      );
      return {
        outcome: 'disabled',
        message: `${targetAirman.rank} ${targetAirman.name} (${targetRole}) was temporarily disabled instead of permanently removed because your role is ${currentRole}. A higher role or Master Controller can re-enable them.`,
      };
    }

    if (targetAirman.bdNo) {
      handleRemoveRecentUserId(targetAirman.bdNo);
    }

    updateAndSaveState(
      (prev) => {
        const updatedList = getUnitAirmen(prev, unitName).filter((a) => a.id !== airmanId);
        return setUnitAirmen(
          { ...prev, disposals: prev.disposals.filter((d) => d.airmanId !== airmanId) },
          unitName,
          updatedList
        );
      },
      {
        area: 'Nominal Roll',
        unitName,
        action: `Removed airman ${targetAirman.rank} ${targetAirman.name} (BD ${targetAirman.bdNo || '-'}) from Nominal Roll & User Management`,
      },
      {
        forceNominalUnit: unitName,
        syncRoster: true,
        deletedAirman: { id: airmanId, bdNo: targetAirman?.bdNo },
      }
    );
    return {
      outcome: 'removed',
      message: `Removed ${targetAirman.rank} ${targetAirman.name} from ${unitName} Nominal Roll & User Management.`,
    };
  };

  const handleEnableAirman = (
    unitName: string,
    airmanId: string
  ): { ok: boolean; message: string } => {
    const targetAirman = getUnitAirmen(dayState, unitName).find((a) => a.id === airmanId);
    if (!targetAirman) {
      return { ok: false, message: 'Personnel record not found.' };
    }
    const hasUnitEditPerm =
      isMasterSession ||
      canManage('manageUsers') ||
      ((canManage('deleteNominalRollAirman') || canManage('manageNominalRoll')) &&
        canEditUnitNominalRoll(unitName));
    if (!hasUnitEditPerm || !canEnableDisabledAirman(actorRole, targetAirman)) {
      return {
        ok: false,
        message: `Only an equal/higher role (${getAirmanEffectiveRole(targetAirman)}+) or Master Controller can re-enable this account.`,
      };
    }

    updateAndSaveState(
      (prev) => {
        const updatedList = getUnitAirmen(prev, unitName).map((a) => {
          if (a.id !== airmanId) return a;
          const {
            disabled: _d,
            disabledAt: _da,
            disabledBy: _db,
            disabledByRole: _dbr,
            ...rest
          } = a;
          return {
            ...rest,
            status: 'on_parade' as const,
            currentDuty: undefined,
          };
        });
        return setUnitAirmen(prev, unitName, updatedList);
      },
      {
        area: 'Nominal Roll',
        unitName,
        action: `Re-enabled ${targetAirman.rank} ${targetAirman.name} (BD ${targetAirman.bdNo || '-'}) in ${unitName} Nominal Roll & User Management`,
      },
      {
        forceNominalUnit: unitName,
        syncRoster: true,
      }
    );
    return {
      ok: true,
      message: `Re-enabled ${targetAirman.rank} ${targetAirman.name} in ${unitName} Nominal Roll & User Management.`,
    };
  };

  const handleAddAirmanFromSettings = (newAirmanData: Omit<Airman, 'id'>) => {
    const targetUnit = newAirmanData.unit || activeUnitName;
    if (!canManage('manageUsers') || !canEditUnitNominalRoll(targetUnit)) return;
    updateAndSaveState(
      (prev) => {
        if (newAirmanData.bdNo && findExistingBdConflict(prev, newAirmanData.bdNo)) {
          return prev;
        }
        const currentList = getUnitAirmen(prev, targetUnit);
        const updatedList = sortAirmenBySeniority([
          ...currentList,
          {
            ...newAirmanData,
            role: currentRole === 'OWNER' ? newAirmanData.role || 'USER' : 'USER',
            unit: targetUnit,
            id: `airman-${Date.now()}`,
          },
        ]);
        return setUnitAirmen(prev, targetUnit, updatedList);
      },
      {
        area: 'Nominal Roll',
        unitName: targetUnit,
        action: `Added user ${newAirmanData.rank} ${newAirmanData.name} (BD ${newAirmanData.bdNo || '-'})`,
      },
      {
        syncRoster: true,
      }
    );
  };

  const handleUpdateUserProfile = (
    unitName: string,
    airmanId: string,
    updates: {
      rank?: Rank;
      name?: string;
      bdNo?: string;
      trade?: string;
      flight?: string;
      role?: UserRole;
      adminPin?: string;
    }
  ) => {
    if (!canManage('manageUsers') || !canEditUnitNominalRoll(unitName)) return;
    const targetAirman = getUnitAirmen(dayState, unitName).find((a) => a.id === airmanId);
    const changes: string[] = [];
    const canChangeRole = currentRole === 'OWNER' || currentRole === 'SUPER_ADMIN';
    if (
      canChangeRole &&
      updates.role &&
      updates.role !== (targetAirman?.role || 'USER')
    ) {
      changes.push(`Role → ${updates.role}`);
    }
    if (updates.adminPin !== undefined && updates.adminPin !== (targetAirman?.adminPin || '')) {
      changes.push(updates.adminPin ? 'Admin Login PIN updated' : 'Admin Login PIN cleared');
    }
    if (updates.name && updates.name !== targetAirman?.name) {
      changes.push(`Name → ${updates.name}`);
    }
    if (updates.rank && updates.rank !== targetAirman?.rank) {
      changes.push(`Rank → ${updates.rank}`);
    }

    updateAndSaveState(
      (prev) => {
        if (
          updates.bdNo &&
          findExistingBdConflict(prev, updates.bdNo, airmanId)
        ) {
          return prev;
        }
        const updatedList = getUnitAirmen(prev, unitName).map((a) => {
          if (a.id !== airmanId) return a;
          const next: Airman = { ...a };
          if (updates.rank !== undefined) next.rank = updates.rank;
          if (updates.name !== undefined) next.name = updates.name.trim();
          if (updates.bdNo !== undefined) next.bdNo = updates.bdNo.trim();
          if (updates.trade !== undefined) next.trade = updates.trade.trim();
          if (updates.flight !== undefined) next.flight = updates.flight.trim();
          if (canChangeRole && updates.role !== undefined) {
            // Only OWNER can promote to or demote from OWNER
            if (currentRole === 'OWNER' || (updates.role !== 'OWNER' && a.role !== 'OWNER')) {
              next.role = updates.role;
            }
          }
          if (updates.adminPin !== undefined) {
            const cleanPin = updates.adminPin.trim();
            if (cleanPin) {
              next.adminPin = cleanPin;
            } else if ((next.role || 'USER') === 'USER') {
              delete next.adminPin;
            }
          }
          return next;
        });
        return setUnitAirmen(prev, unitName, updatedList);
      },
      {
        area: 'Nominal Roll',
        unitName,
        action: targetAirman
          ? `Updated profile for ${targetAirman.rank} ${targetAirman.name} (BD ${targetAirman.bdNo || '-'})${
              changes.length ? `: ${changes.join(', ')}` : ''
            }`
          : 'Updated user profile in User Management',
      },
      {
        syncRoster: true,
      }
    );
  };

  const handleSaveRolePermissions = (next: RolePermissionsConfig) => {
    if (currentRole !== 'OWNER') return;
    const saved = saveRolePermissions(next);
    setRolePermissions(saved);
    markSettingsChangedForCloud(
      dayState.preparedBy,
      dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
      { rolePermissions: saved }
    );
    void flushCloudUploads();
  };

  const handlePullLatestFromCloud = async () => {
    const result = await downloadFromCloudOnEnter(dateIso);
    let nextWings = wings;
    if (result.settings) {
      savePreparedByStorage(result.settings.preparedBy);
      saveCustomDisposalsList(result.settings.savedCustomDisposals);
      saveHiddenQuickEditDisposals(result.settings.hiddenQuickEditDisposals);
      if (Array.isArray(result.settings.loginHistory)) {
        const mergedHistory = mergeLoginHistoryLists(result.settings.loginHistory, loadLoginHistory());
        saveLoginHistoryList(mergedHistory);
        setLoginHistory(mergedHistory);
      }
      if (typeof result.settings.appNotice === 'string') {
        saveAppNoticeStorage(result.settings.appNotice);
        setAppNotice(result.settings.appNotice);
        setIsNoticeDismissed(false);
      }
      if (Array.isArray(result.settings.wings) && result.settings.wings.length > 0) {
        nextWings = saveWingsConfig(result.settings.wings);
        setWings(nextWings);
      }
      if (result.settings.rolePermissions) {
        const savedPerms = saveRolePermissions(result.settings.rolePermissions);
        setRolePermissions(savedPerms);
      }
      syncedSettingsHashRef.current = computeSettingsFingerprint(result.settings);
    }

    let normalizedPrior: DayState | null = null;
    if (result.priorCloudDayState) {
      normalizedPrior = applyMasterRosterToDayState(
        normalizeDayState(result.priorCloudDayState)
      );
      saveDayState(normalizedPrior);
    }

    if (result.dayState) {
      const baseCloud = applyMasterRosterToDayState(normalizeDayState(result.dayState));
      const carriedCloud = carryForwardPriorUnitRows(baseCloud, normalizedPrior);
      const normalizedCloud = ensureDayStateHasConfiguredUnits(
        {
          ...carriedCloud,
          consolidatedUnits: syncConsolidated155Row(
            carriedCloud.consolidatedUnits,
            carriedCloud
          ),
        },
        nextWings
      );
      if (result.settings) {
        normalizedCloud.preparedBy = result.settings.preparedBy;
        normalizedCloud.savedCustomDisposals = result.settings.savedCustomDisposals;
      }
      saveDayState(normalizedCloud);
      syncedDayHashesRef.current.set(normalizedCloud.date, computeDayFingerprint(baseCloud));
      setDayState(normalizedCloud);
    }
  };

  const handleSyncNowToCloud = async () => {
    const currentSettings: CloudSettings = {
      preparedBy: dayState.preparedBy,
      savedCustomDisposals: dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
      hiddenQuickEditDisposals: loadHiddenQuickEditDisposals(),
      loginHistory: loadLoginHistory(),
      appNotice: loadAppNotice(),
      wings: loadWingsConfig(),
      rolePermissions: loadRolePermissions(),
    };
    await uploadDayToCloud(dayState);
    syncedDayHashesRef.current.set(dayState.date, computeDayFingerprint(dayState));
    dirtyDaysRef.current.delete(dayState.date);
    await uploadSettingsToCloud(currentSettings);
    syncedSettingsHashRef.current = computeSettingsFingerprint(currentSettings);
    dirtySettingsRef.current = null;
  };

  const handleClearLoginHistory = () => {
    if (!canManage('settingsHistory')) return;
    saveLoginHistoryList([]);
    setLoginHistory([]);
    markSettingsChangedForCloud(
      dayState.preparedBy,
      dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
      { loginHistory: [] }
    );
    void flushCloudUploads();
  };

  const handleSaveAppNotice = (notice: string) => {
    if (!canManage('settingsNotice')) return;
    const clean = saveAppNoticeStorage(notice);
    setAppNotice(clean);
    setIsNoticeDismissed(false);
    markSettingsChangedForCloud(
      dayState.preparedBy,
      dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
      { appNotice: clean }
    );
    void flushCloudUploads();
  };

  const handleSaveMasterAuth = React.useCallback(
    async (config: MasterAuthConfig) => {
      const saved = saveMasterAuthConfig(config) || config;
      setMasterAuthConfig(saved);
      const syncRes = await uploadMasterAuthToCloud(saved);
      setMasterCloudSyncStatus(syncRes.synced ? 'synced' : 'local-only');
      return syncRes;
    },
    []
  );

  const refreshMasterAuthFromCloud = React.useCallback(async (): Promise<MasterAuthConfig | null> => {
    const cloudMaster = await downloadMasterAuthFromCloud();
    if (cloudMaster) {
      const localMaster = loadMasterAuthConfig();
      if (
        !localMaster ||
        (cloudMaster.updatedAtIso || '') >= (localMaster.updatedAtIso || '')
      ) {
        const savedMaster = saveMasterAuthConfig(cloudMaster);
        if (savedMaster) {
          setMasterAuthConfig(savedMaster);
          setMasterCloudSyncStatus('synced');
          return savedMaster;
        }
      }
      setMasterCloudSyncStatus('synced');
      return localMaster || cloudMaster;
    }
    return loadMasterAuthConfig();
  }, []);

  const handleActivateMasterAccess = React.useCallback(
    (masterUserId: string) => {
      const cleanId = masterUserId.trim() || 'MASTER';
      const matchedOp = findOperatorByBd(dayState, cleanId);
      const masterProfile: OperatorProfile = matchedOp || {
        bdNo: cleanId,
        rank: 'MASTER',
        name: 'Master Controller',
        trade: 'Command',
        flight: 'HQ',
      };
      saveMasterSession(true);
      clearGuestSession();
      saveVerifiedOperator(masterProfile);
      setRecentUserIds(recordRecentUserId(cleanId));
      setIsGuestSession(false);
      setIsMasterSession(true);
      setIsMasterUnlocked(true);
      verifiedOperatorRef.current = masterProfile;
      setVerifiedOperator(masterProfile);
      setIsOperatorAuthOpen(false);
      setIsQuickEditActive(false);

      const nextHistory = recordLoginHistoryEntry(masterProfile, 'Portal');
      setLoginHistory(nextHistory);
      markSettingsChangedForCloud(
        dayState.preparedBy,
        dayState.savedCustomDisposals ?? loadSavedCustomDisposals(),
        { loginHistory: nextHistory }
      );
      void flushCloudUploads();
    },
    [dayState, flushCloudUploads, markSettingsChangedForCloud]
  );

  const handleDeactivateMasterAccess = React.useCallback(() => {
    clearMasterSession();
    setIsMasterSession(false);
    if (verifiedOperatorRef.current?.rank === 'MASTER') {
      clearVerifiedOperator();
      verifiedOperatorRef.current = null;
      setVerifiedOperator(null);
      setIsMasterControlOpen(false);
      setIsMasterUnlocked(false);
      setIsSettingsOpen(false);
    }
  }, []);

  const handleImpersonateUser = React.useCallback(
    (airman: Airman) => {
      const bd = (airman.bdNo || '').trim();
      if (!/^\d{6}$/.test(bd)) return;
      clearMasterSession();
      setIsMasterSession(false);
      const profile: OperatorProfile = {
        bdNo: bd,
        rank: airman.rank,
        name: airman.name,
        trade: airman.trade || '',
        flight: airman.flight || '',
      };
      clearGuestSession();
      saveVerifiedOperator(profile);
      setIsGuestSession(false);
      verifiedOperatorRef.current = profile;
      setVerifiedOperator(profile);
      setIsMasterUnlocked(false);
      if (airman.unit) {
        handleTabChange(airman.unit);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [wings]
  );

  const handleBackupRestored = React.useCallback(() => {
    const restoredWings = loadWingsConfig();
    setWings(restoredWings);
    setRolePermissions(loadRolePermissions());
    setAppNotice(loadAppNotice());
    setDayState(loadDayState(dateIso));
  }, [dateIso]);

  const masterControlCenterModal = (
    <MasterControlCenterModal
      isOpen={isMasterControlOpen}
      isUnlocked={isMasterUnlocked || isMasterSession}
      isMasterSession={isMasterSession}
      masterAuthConfig={masterAuthConfig}
      masterCloudSyncStatus={masterCloudSyncStatus}
      onUnlockChange={setIsMasterUnlocked}
      onClose={() => setIsMasterControlOpen(false)}
      onSaveMasterAuth={handleSaveMasterAuth}
      onRefreshMasterAuth={refreshMasterAuthFromCloud}
      onActivateMasterAccess={handleActivateMasterAccess}
      onDeactivateMasterAccess={handleDeactivateMasterAccess}
      onImpersonateUser={handleImpersonateUser}
      dayState={dayState}
      wings={wings}
      operator={verifiedOperator}
      operatorRole={currentRole}
      rolePermissions={rolePermissions}
      onSaveRolePermissions={handleSaveRolePermissions}
      onUpdateUserProfile={handleUpdateUserProfile}
      onEnableAirman={handleEnableAirman}
      onDeleteAirman={handleDeleteAirmanByUnit}
      onOpenSettingsTab={(tab) => guardNominalRollNavigation(() => openSettingsModal(tab))}
      onNavigateTarget={(target, wingId) =>
        guardNominalRollNavigation(() => handleTabChange(target, wingId))
      }
      onSyncNowToCloud={handleSyncNowToCloud}
      onPullLatestFromCloud={handlePullLatestFromCloud}
      onBackupRestored={handleBackupRestored}
      appNotice={appNotice}
      onSaveAppNotice={handleSaveAppNotice}
      loginHistory={loginHistory}
      onClearLoginHistory={handleClearLoginHistory}
    />
  );

  const activeUnitAirmenCount = getActiveUnitAirmen(viewDayState, activeUnitName).length;
  const visibleDayLogs =
    isRestrictedUser && userCanonicalUnit
      ? (viewDayState.updateLogs || []).filter(
          (entry) => entry.unitName.toLowerCase() === userCanonicalUnit.toLowerCase()
        )
      : viewDayState.updateLogs || [];
  const activeWingLogsCount = visibleDayLogs.filter((entry) => {
    const entryUnitLower = (entry.unitName || '').trim().toLowerCase();
    return (
      entryUnitLower === activeWing.name.toLowerCase() ||
      entryUnitLower === activeWing.shortName.toLowerCase() ||
      activeWing.units.some((u) => u.toLowerCase() === entryUnitLower)
    );
  }).length;
  const activeUnitLogsCount = visibleDayLogs.filter(
    (entry) => entry.unitName === activeUnitName
  ).length;

  if (!verifiedOperator && !isGuestSession) {
    return (
      <>
        <LoginPortalView
          dayState={dayState}
          wings={wings}
          recentUserIds={recentUserIds}
          masterAuthConfig={masterAuthConfig}
          onRemoveRecentUserId={handleRemoveRecentUserId}
          onLogin={handleOperatorVerified}
          onSignUp={handleSignUpFromPortal}
          onGuestLogin={handleGuestLogin}
          onOpenMasterControlCenter={() => setIsMasterControlOpen(true)}
          onMasterLogin={handleActivateMasterAccess}
          onRefreshMasterAuth={refreshMasterAuthFromCloud}
          onSaveMasterAuth={handleSaveMasterAuth}
        />
        {masterControlCenterModal}
        <OfflineIndicator />
      </>
    );
  }

  if (isCalendarOpen) {
    return (
      <>
        <DatePickerModal
          isOpen={true}
          selectedDateIso={dateIso}
          onSelectDate={(iso) => {
            handleDateChange(iso);
            setIsCalendarOpen(false);
          }}
          onClose={() => setIsCalendarOpen(false)}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#070d18] text-slate-100 flex font-sans antialiased selection:bg-emerald-500 selection:text-black print:block print:min-h-0 print:w-full print:bg-white">
      {/* Left Navigation Sidebar (Pic 2 Layout) */}
      {!isQuickEditActive && !isPrintOpen && (
        <Sidebar
          wings={visibleWings}
          activeWingId={activeWing.id}
          activeTab={activeTab}
          dayState={viewDayState}
          operator={verifiedOperator}
          operatorRole={currentRole}
          isMasterSession={isMasterSession}
          brandTitle={
            isRestrictedUser && userCanonicalUnit
              ? userCanonicalUnit
              : isWingAdmin
                ? activeWing.shortName || activeWing.name
                : 'BAF BASE ZHR'
          }
          sidebarAllowedUnits={
            isRestrictedUser && userCanonicalUnit ? [userCanonicalUnit] : undefined
          }
          isCollapsed={isSidebarCollapsed}
          isMobileOpen={isMobileSidebarOpen}
          isSettingsOpen={isSettingsOpen}
          canAccessSettings={canView('accessSettings')}
          showOverview={canView('menuOverview')}
          showSquadrons={canView('menuSquadrons')}
          onToggleCollapse={() => setIsSidebarCollapsed((p) => !p)}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          onSelectWing={(wing) =>
            guardNominalRollNavigation(() => {
              setActiveWingId(wing.id);
              setActiveTab(wing.name);
              setWingSubTab('consolidated');
            })
          }
          onSelectUnit={(unitName, wingId) =>
            guardNominalRollNavigation(() => handleTabChange(unitName, wingId))
          }
          onOpenSettings={() => guardNominalRollNavigation(() => openSettingsModal('theme'))}
          onOpenDownloads={() => setIsDownloadsOpen(true)}
          onOpenMasterControlCenter={() => setIsMasterControlOpen(true)}
          onLogout={() => guardNominalRollNavigation(handleLogout)}
        />
      )}

      {/* Right Main Workspace Column */}
      <div
        className={
          isPrintOpen
            ? 'no-print flex-1 flex flex-col min-w-0'
            : 'flex-1 flex flex-col min-w-0'
        }
      >
        {/* Top Header Bar hidden during isolated Quick Edit Sqn Count page */}
        {!isQuickEditActive && (
          <ControlsBar
            dateIso={dateIso}
            formattedDate={dayState.formattedDisplayDate}
            onPrevDate={() => guardNominalRollNavigation(handlePrevDate)}
            onNextDate={() => guardNominalRollNavigation(handleNextDate)}
            onOpenCalendar={() => guardNominalRollNavigation(() => setIsCalendarOpen(true))}
            onOpenPrint={() =>
              guardNominalRollNavigation(() => canView('exportPrintReport') && setIsPrintOpen(true))
            }
            activeTab={activeTab}
            isWingView={isWingView}
            wingSubTab={wingSubTab}
            unitSubTab={unitSubTab}
            operator={verifiedOperator}
            canExportPrint={canView('exportPrintReport')}
            canOpenCloudSync={canView('accessSettings') && canView('manageCloudAndNotice')}
            onLogout={() => guardNominalRollNavigation(handleLogout)}
            onOpenMobileMenu={() => setIsMobileSidebarOpen(true)}
            onOpenCloudSync={() => guardNominalRollNavigation(() => openSettingsModal('sync'))}
          />
        )}

        {/* Shared App Notice Banner (managed in Settings -> App Notice, hidden for Guest format-only preview) */}
        {!isQuickEditActive && !isGuestSession && appNotice.trim() && !isNoticeDismissed && (
          <div className="w-full max-w-7xl mx-auto px-3 sm:px-5 pt-3">
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-amber-950/35 border border-amber-500/35 text-amber-200 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Megaphone className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="truncate sm:whitespace-normal font-medium">{appNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsNoticeDismissed(true)}
                aria-label="Dismiss notice"
                className="text-amber-300/70 hover:text-amber-100 p-0.5 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <main className="flex-1 w-full pt-3 sm:pt-4 pb-6">
          {(isWingView && !canView('menuOverview')) || (!isWingView && !canView('menuSquadrons')) ? (
            <div className="w-full max-w-3xl mx-auto px-4 py-12">
              <div className="bg-[#0d1728] border border-amber-500/35 rounded-2xl p-6 text-center space-y-2">
                <Lock className="w-7 h-7 text-amber-400 mx-auto" />
                <div className="text-sm font-bold text-white">Access Restricted by Owner</div>
                <div className="text-xs text-slate-400">
                  {isWingView ? 'Overview' : 'Squadrons / Units'} menu is currently hidden for{' '}
                  {currentRole}.
                </div>
              </div>
            </div>
          ) : isWingView ? (
            <>
              {/* Separate Sub-Option Boxes (Consolidated State, Prepared By, Update Log) */}
              {!isQuickEditActive && (
                <div className="w-full max-w-7xl mx-auto px-3 sm:px-5 mb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {canView('viewConsolidatedState') && (
                      <button
                        type="button"
                        onClick={() => {
                          setWingSubTab('consolidated');
                          setIsPreparedByOpen(false);
                        }}
                        className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all duration-300 ease-out cursor-pointer active:scale-95 ${
                          wingSubTab === 'consolidated' && !isPreparedByOpen
                            ? 'subtab-box-btn-active bg-gradient-to-r from-[#00d45e] via-[#00b853] to-[#059669] border-emerald-400/80 text-slate-950 shadow-md shadow-emerald-950/50 scale-[1.02]'
                            : 'subtab-box-btn bg-gradient-to-r from-[#0e192d] to-[#0a1322] border-[#1f3152] hover:border-emerald-500/50 text-slate-300 hover:text-white shadow-sm'
                        }`}
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                        <span>Consolidated State</span>
                      </button>
                    )}
                    {canManage('editPreparedBy') && (
                      <button
                        type="button"
                        onClick={() => requireOperatorAuth(() => setIsPreparedByOpen(true))}
                        className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all duration-300 ease-out cursor-pointer active:scale-95 ${
                          isPreparedByOpen
                            ? 'subtab-box-btn-active bg-gradient-to-r from-[#00d45e] via-[#00b853] to-[#059669] border-emerald-400/80 text-slate-950 shadow-md shadow-emerald-950/50 scale-[1.02]'
                            : 'subtab-box-btn bg-gradient-to-r from-[#0e192d] to-[#0a1322] border-[#1f3152] hover:border-emerald-500/50 text-slate-300 hover:text-white shadow-sm'
                        }`}
                      >
                        <UserCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Prepared By</span>
                      </button>
                    )}
                    {canView('viewUpdateLog') && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsPreparedByOpen(false);
                          setWingSubTab('log');
                        }}
                        className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all duration-300 ease-out cursor-pointer active:scale-95 ${
                          wingSubTab === 'log' && !isPreparedByOpen
                            ? 'subtab-box-btn-active bg-gradient-to-r from-[#00d45e] via-[#00b853] to-[#059669] border-emerald-400/80 text-slate-950 shadow-md shadow-emerald-950/50 scale-[1.02]'
                            : 'subtab-box-btn bg-gradient-to-r from-[#0e192d] to-[#0a1322] border-[#1f3152] hover:border-emerald-500/50 text-slate-300 hover:text-white shadow-sm'
                        }`}
                      >
                        <History className="w-3.5 h-3.5 shrink-0" />
                        <span>Update Log</span>
                        <span
                          className={`subtab-count-pill ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                            wingSubTab === 'log' && !isPreparedByOpen
                              ? 'bg-slate-950/20 text-slate-950'
                              : 'bg-slate-900/70 text-slate-200'
                          }`}
                        >
                          {activeWingLogsCount}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div key={`${activeWing.id}-${wingSubTab}`} className="animate-tab-enter">
                {wingSubTab === 'log' ? (
                  canView('viewUpdateLog') ? (
                    <StateUpdateLogView
                      dayState={viewDayState}
                      wings={wings}
                      activeWing={activeWing}
                      lockedUnit={
                        isRestrictedUser && userCanonicalUnit ? userCanonicalUnit : undefined
                      }
                      isGuestView={isGuestSession}
                    />
                  ) : (
                    <div className="w-full max-w-3xl mx-auto px-4 py-12">
                      <div className="bg-[#0d1728] border border-amber-500/35 rounded-2xl p-6 text-center space-y-2">
                        <Lock className="w-7 h-7 text-amber-400 mx-auto" />
                        <div className="text-sm font-bold text-white">Access Restricted by Owner</div>
                        <div className="text-xs text-slate-400">
                          Update Log access is currently disabled for {currentRole}.
                        </div>
                      </div>
                    </div>
                  )
                ) : canView('viewConsolidatedState') ? (
                  <ConsolidatedWingView
                    dayState={viewDayState}
                    activeWing={activeWing}
                    preparedBy={activeWingPreparedBy}
                    canQuickEdit={canManage('editQuickSqnCount')}
                    showPreparedBy={canView('editPreparedBy')}
                    lockedUnit={
                      isRestrictedUser && userCanonicalUnit ? userCanonicalUnit : undefined
                    }
                    isGuestView={isGuestSession}
                    onUpdateSquadronRow={handleUpdateSquadronRow}
                    onSelectUnit={(unitName) => handleTabChange(unitName)}
                    onAddCustomDisposal={handleAddCustomDisposal}
                    onDeleteCustomDisposal={handleDeleteCustomDisposal}
                    onRequireAuth={requireOperatorAuth}
                    onEditingChange={setIsQuickEditActive}
                    onSettingsChanged={() =>
                      markSettingsChangedForCloud(
                        dayState.preparedBy,
                        dayState.savedCustomDisposals ?? loadSavedCustomDisposals()
                      )
                    }
                  />
                ) : (
                  <div className="w-full max-w-3xl mx-auto px-4 py-12">
                    <div className="bg-[#0d1728] border border-amber-500/35 rounded-2xl p-6 text-center space-y-2">
                      <Lock className="w-7 h-7 text-amber-400 mx-auto" />
                      <div className="text-sm font-bold text-white">Access Restricted by Owner</div>
                      <div className="text-xs text-slate-400">
                        Consolidated Wing State view is currently disabled for {currentRole}.
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Separate Sub-Option Boxes inside each Squadron/Unit (Night Count State, Nominal Roll, Update Log) */}
              <div className="w-full max-w-7xl mx-auto px-3 sm:px-5 mb-3">
                <div className="flex flex-wrap items-center gap-2">
                  {canView('viewUnitDetails') && (
                    <button
                      type="button"
                      onClick={() => guardNominalRollNavigation(() => setUnitSubTab('state'))}
                      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all duration-300 ease-out cursor-pointer active:scale-95 ${
                        unitSubTab === 'state'
                          ? 'subtab-box-btn-active bg-gradient-to-r from-[#00d45e] via-[#00b853] to-[#059669] border-emerald-400/80 text-slate-950 shadow-md shadow-emerald-950/50 scale-[1.02]'
                          : 'subtab-box-btn bg-gradient-to-r from-[#0e192d] to-[#0a1322] border-[#1f3152] hover:border-emerald-500/50 text-slate-300 hover:text-white shadow-sm'
                      }`}
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                      <span>Night Count State</span>
                    </button>
                  )}
                  {canView('manageNominalRoll') && (
                    <button
                      type="button"
                      onClick={() => {
                        setUnitSubTab('nominalRoll');
                        window.scrollTo({ top: 0, behavior: 'auto' });
                      }}
                      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all duration-300 ease-out cursor-pointer active:scale-95 ${
                        unitSubTab === 'nominalRoll'
                          ? 'subtab-box-btn-active bg-gradient-to-r from-[#00d45e] via-[#00b853] to-[#059669] border-emerald-400/80 text-slate-950 shadow-md shadow-emerald-950/50 scale-[1.02]'
                          : 'subtab-box-btn bg-gradient-to-r from-[#0e192d] to-[#0a1322] border-[#1f3152] hover:border-emerald-500/50 text-slate-300 hover:text-white shadow-sm'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span>Nominal Roll</span>
                      <span
                        className={`subtab-count-pill ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                          unitSubTab === 'nominalRoll'
                            ? 'bg-slate-950/20 text-slate-950'
                            : 'bg-slate-900/70 text-slate-200'
                        }`}
                      >
                        {activeUnitAirmenCount}
                      </span>
                    </button>
                  )}
                  {canView('viewUnitUpdateLog') && (
                    <button
                      type="button"
                      onClick={() => guardNominalRollNavigation(() => setUnitSubTab('log'))}
                      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all duration-300 ease-out cursor-pointer active:scale-95 ${
                        unitSubTab === 'log'
                          ? 'subtab-box-btn-active bg-gradient-to-r from-[#00d45e] via-[#00b853] to-[#059669] border-emerald-400/80 text-slate-950 shadow-md shadow-emerald-950/50 scale-[1.02]'
                          : 'subtab-box-btn bg-gradient-to-r from-[#0e192d] to-[#0a1322] border-[#1f3152] hover:border-emerald-500/50 text-slate-300 hover:text-white shadow-sm'
                      }`}
                    >
                      <History className="w-3.5 h-3.5 shrink-0" />
                      <span>Update Log</span>
                      <span
                        className={`subtab-count-pill ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                          unitSubTab === 'log'
                            ? 'bg-slate-950/20 text-slate-950'
                            : 'bg-slate-900/70 text-slate-200'
                        }`}
                      >
                        {activeUnitLogsCount}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <div key={`${activeUnitName}-${unitSubTab}`} className="animate-tab-enter">
                {unitSubTab === 'state' ? (
                  canView('viewUnitDetails') ? (
                    <UnitStateView
                      unitName={activeUnitName}
                      dayState={viewDayState}
                      onRemoveDisposal={handleRemoveDisposal}
                      onToggleAirmanParade={handleToggleAirmanParade}
                      onSelectAirmanForDisposal={() => setUnitSubTab('nominalRoll')}
                      onUpdateRemarks={handleUpdateRemarks}
                      onCommitRemarks={handleCommitRemarks}
                      onRequireAuth={requireOperatorAuth}
                      isOperatorVerified={Boolean(verifiedOperator)}
                      canEditRemarks={canManage('editUnitDisposals') && isOwnOfficeUnit}
                      isGuestView={isGuestSession}
                    />
                  ) : (
                    <div className="w-full max-w-3xl mx-auto px-4 py-12">
                      <div className="bg-[#0d1728] border border-amber-500/35 rounded-2xl p-6 text-center space-y-2">
                        <Lock className="w-7 h-7 text-amber-400 mx-auto" />
                        <div className="text-sm font-bold text-white">Access Restricted by Owner</div>
                        <div className="text-xs text-slate-400">
                          Unit Night Count State view is currently disabled for {currentRole}.
                        </div>
                      </div>
                    </div>
                  )
                ) : unitSubTab === 'nominalRoll' ? (
                  canView('manageNominalRoll') ? (
                    <NominalRollView
                      unitName={activeUnitName}
                      dayState={viewDayState}
                      pendingDisposals={pendingNominalDisposals}
                      onStageAirmanDisposal={handleStageAirmanDisposal}
                      onStageClearAllDisposals={handleStageClearAllDisposals}
                      onSavePendingDisposals={() => commitPendingNominalDisposals()}
                      onDiscardPendingDisposals={handleDiscardPendingDisposals}
                      onUpdateAirmanFull={handleUpdateAirmanFull}
                      onAddAirman={handleAddAirmanToRoster}
                      onAddAirmenBulk={handleAddAirmenBulk}
                      onDeleteAirman={handleDeleteAirman}
                      onEnableAirman={handleEnableAirman}
                      onDeleteCustomDisposal={handleDeleteCustomDisposal}
                      onRequireAuth={requireOperatorAuth}
                      operatorRole={actorRole}
                      canEditDisposals={canManage('editUnitDisposals') && isOwnOfficeUnit}
                      canManageNominalRoll={canManage('manageNominalRoll') && isOwnOfficeUnit}
                      canDeleteAirman={canManage('deleteNominalRollAirman') && isOwnOfficeUnit}
                      readOnlyScopeNote={
                        !isOwnOfficeUnit && isWingAdmin && userCanonicalUnit
                          ? `View Only — ADMIN can only manage Nominal Roll for own office (${userCanonicalUnit}). Other Wing Squadrons are managed via Consolidated Quick Edit.`
                          : undefined
                      }
                      isGuestView={isGuestSession}
                    />
                  ) : (
                    <div className="w-full max-w-3xl mx-auto px-4 py-12">
                      <div className="bg-[#0d1728] border border-amber-500/35 rounded-2xl p-6 text-center space-y-2">
                        <Lock className="w-7 h-7 text-amber-400 mx-auto" />
                        <div className="text-sm font-bold text-white">Access Restricted by Owner</div>
                        <div className="text-xs text-slate-400">
                          Nominal Roll access is currently disabled for {currentRole}.
                        </div>
                      </div>
                    </div>
                  )
                ) : canView('viewUnitUpdateLog') ? (
                  <StateUpdateLogView
                    dayState={viewDayState}
                    wings={wings}
                    activeWing={activeWing}
                    unitFilter={activeUnitName}
                    lockedUnit={
                      isRestrictedUser && userCanonicalUnit ? userCanonicalUnit : undefined
                    }
                    isGuestView={isGuestSession}
                  />
                ) : (
                  <div className="w-full max-w-3xl mx-auto px-4 py-12">
                    <div className="bg-[#0d1728] border border-amber-500/35 rounded-2xl p-6 text-center space-y-2">
                      <Lock className="w-7 h-7 text-amber-400 mx-auto" />
                      <div className="text-sm font-bold text-white">Access Restricted by Owner</div>
                      <div className="text-xs text-slate-400">
                        Update Log access is currently disabled for {currentRole}.
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </main>

        {/* Bottom Workspace Footer (Pic 2 Style) */}
        {!isQuickEditActive && (
          <footer className="border-t border-[#142036] bg-[#060c17] px-4 sm:px-6 py-2.5 text-[11px] text-slate-400">
            <div className="w-full max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-1.5">
              <span className="font-semibold text-slate-300">
                {isRestrictedUser && userCanonicalUnit
                  ? userCanonicalUnit
                  : isWingAdmin
                    ? activeWing.shortName || activeWing.name
                    : 'BAF BASE ZHR'}{' '}
                • Night Count State System
              </span>
              <span className="text-slate-500">
                Bangladesh Air Force • Confidential Personnel Night Count Register
              </span>
            </div>
          </footer>
        )}
      </div>

      <DownloadsModal
        isOpen={isDownloadsOpen}
        onClose={() => setIsDownloadsOpen(false)}
      />

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        initialTab={settingsInitialTab}
        onClose={() => setIsSettingsOpen(false)}
        operator={verifiedOperator}
        operatorRole={currentRole}
        themePref={themePref}
        onChangeThemePref={handleChangeThemePref}
        rolePermissions={rolePermissions}
        onSaveRolePermissions={handleSaveRolePermissions}
        canManageWings={canManage('manageWingsAndUnits')}
        canManageUsers={canManage('manageUsers')}
        canManageCloudAndNotice={canManage('manageCloudAndNotice')}
        isGuestView={isGuestSession}
        loginHistory={
          isGuestSession
            ? []
            : isRestrictedUser && verifiedOperator
              ? loginHistory.filter((h) => h.bdNo === verifiedOperator.bdNo)
              : loginHistory
        }
        onRefreshLoginHistory={handlePullLatestFromCloud}
        onClearLoginHistory={handleClearLoginHistory}
        onSyncNowToCloud={handleSyncNowToCloud}
        onPullLatestFromCloud={handlePullLatestFromCloud}
        appNotice={isGuestSession ? '' : appNotice}
        onSaveAppNotice={handleSaveAppNotice}
        onRequireAuth={requireOperatorAuth}
        dayState={viewDayState}
        wings={
          isGuestSession
            ? visibleWings.map((w) => ({ ...w, preparedBy: undefined }))
            : visibleWings
        }
        restrictedUnitName={isRestrictedUser && userCanonicalUnit ? userCanonicalUnit : undefined}
        onAddUnitToWing={handleAddUnitToWing}
        onUpdateUnitConfig={handleUpdateUnitConfig}
        onDeleteUnitFromWing={handleDeleteUnitFromWing}
        onOpenUnitNominalRoll={(unitName) => {
          handleTabChange(unitName);
          setUnitSubTab('nominalRoll');
        }}
        onAddAirmanFromSettings={handleAddAirmanFromSettings}
        onDeleteAirmanFromSettings={handleDeleteAirmanByUnit}
        onEnableAirmanFromSettings={handleEnableAirman}
        isMasterSession={isMasterSession}
        onUpdateUserProfile={handleUpdateUserProfile}
      />

      {/* Operator Authentication Modal */}
      <OperatorAuthModal
        isOpen={isOperatorAuthOpen}
        dayState={dayState}
        initialOperator={verifiedOperator}
        onVerify={handleOperatorVerified}
        onCancel={handleOperatorAuthCancel}
      />

      {/* Prepared By Modal */}
      <PreparedByModal
        isOpen={isPreparedByOpen}
        onClose={() => setIsPreparedByOpen(false)}
        preparedBy={activeWingPreparedBy}
        wingName={activeWing.name}
        onSave={handleSavePreparedBy}
      />

      {/* Official Export / Print Modal */}
      <PrintReportModal
        isOpen={isPrintOpen}
        onClose={() => setIsPrintOpen(false)}
        dayState={viewDayState}
        activeTab={activeTab}
        activeWing={isGuestSession ? { ...activeWing, preparedBy: undefined } : activeWing}
        unitSubTab={unitSubTab === 'nominalRoll' ? 'nominalRoll' : 'state'}
        canDownloadExports={canManageRolePermission(currentRole, 'exportPrintReport', rolePermissions)}
      />

      {/* Master Control Center Modal */}
      {masterControlCenterModal}

      {/* Unsaved Nominal Roll Disposal Changes Popup */}
      {unsavedNavPrompt && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-backdrop-fade">
          <div className="bg-[#0d1728] border border-amber-500/45 w-full max-w-md rounded-2xl shadow-2xl overflow-hidden text-slate-200 animate-modal-pop">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#0e192d]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Unsaved Disposal Changes</h3>
                  <p className="text-[11px] text-slate-400">{activeUnitName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUnsavedNavPrompt(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Stay on Nominal Roll"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-300 leading-relaxed">
                You have{' '}
                <span className="font-bold text-emerald-400">
                  {Object.keys(pendingNominalDisposals).length} unsaved disposal update(s)
                </span>{' '}
                in Nominal Roll. Save before leaving this page so Night Count State and Consolidated
                State update together.
              </p>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setUnsavedNavPrompt(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors cursor-pointer"
                >
                  Stay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const proceed = unsavedNavPrompt.onProceed;
                    setUnsavedNavPrompt(null);
                    handleDiscardPendingDisposals();
                    proceed();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-rose-950/70 hover:bg-rose-900/80 border border-rose-500/40 text-rose-300 font-bold transition-colors cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const proceed = unsavedNavPrompt.onProceed;
                    setUnsavedNavPrompt(null);
                    requireOperatorAuth(() => commitPendingNominalDisposals(proceed));
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00c853] hover:bg-[#00e05d] text-slate-950 font-extrabold shadow-md shadow-emerald-950/50 transition-all cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save &amp; Continue</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
