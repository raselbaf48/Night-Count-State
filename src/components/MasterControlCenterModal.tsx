import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Crown,
  Database,
  Download,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  LogIn,
  Megaphone,
  Power,
  RefreshCw,
  Save,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  Airman,
  DayState,
  LoginHistoryEntry,
  MasterAuthConfig,
  OperatorProfile,
  PermissionLevel,
  Rank,
  RolePermissionKey,
  RolePermissionsConfig,
  UserRole,
  WingConfig,
} from '../types/nightCount';
import {
  ALL_PERMISSION_KEYS,
  DEFAULT_ROLE_PERMISSIONS,
  exportAllNightCountBackup,
  getAllAirmenAcrossUnits,
  getAllConfiguredUnits,
  importNightCountBackup,
} from '../utils/storage';
import { createMasterAuthConfig, verifyMasterCredentials } from '../utils/masterAuth';
import { SettingsTabId } from './SettingsModal';

type MasterTabId = 'overview' | 'access' | 'users' | 'data' | 'credentials';
type ConfigurableRole = 'SUPER_ADMIN' | 'ADMIN' | 'USER' | 'GUEST';

interface MasterControlCenterModalProps {
  isOpen: boolean;
  isUnlocked: boolean;
  isMasterSession: boolean;
  masterAuthConfig: MasterAuthConfig | null;
  masterCloudSyncStatus: 'idle' | 'synced' | 'local-only';
  onUnlockChange: (unlocked: boolean) => void;
  onClose: () => void;
  onSaveMasterAuth: (
    config: MasterAuthConfig
  ) => Promise<{ synced: boolean; permissionPending?: boolean }>;
  onActivateMasterAccess: (masterUserId: string) => void;
  onDeactivateMasterAccess: () => void;
  onImpersonateUser: (airman: Airman) => void;
  dayState: DayState;
  wings: WingConfig[];
  operator: OperatorProfile | null;
  operatorRole: UserRole | 'GUEST';
  rolePermissions: RolePermissionsConfig;
  onSaveRolePermissions: (next: RolePermissionsConfig) => void;
  onUpdateUserProfile: (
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
  ) => void;
  onEnableAirman?: (unitName: string, airmanId: string) => { ok: boolean; message: string };
  onDeleteAirman?: (
    unitName: string,
    airmanId: string
  ) => { outcome: 'removed' | 'disabled' | 'blocked'; message: string } | void;
  onOpenSettingsTab: (tab: SettingsTabId) => void;
  onNavigateTarget: (target: string, wingId?: string) => void;
  onSyncNowToCloud: () => Promise<void>;
  onPullLatestFromCloud: () => Promise<void>;
  onBackupRestored: () => void;
  appNotice: string;
  onSaveAppNotice: (notice: string) => void;
  loginHistory: LoginHistoryEntry[];
  onClearLoginHistory: () => void;
}

const PERMISSION_LABELS: Record<RolePermissionKey, { label: string; group: string }> = {
  menuOverview: { label: 'Overview Menu (Wing Consolidated)', group: 'Overview' },
  viewConsolidatedState: { label: 'View Consolidated State', group: 'Overview' },
  editQuickSqnCount: { label: 'Quick Edit Sqn Count', group: 'Overview' },
  editPreparedBy: { label: 'Prepared By Signature', group: 'Overview' },
  exportPrintReport: { label: 'Print & Export (Doc / JPG)', group: 'Overview' },
  viewUpdateLog: { label: 'Wing State Update Log', group: 'Overview' },
  menuSquadrons: { label: 'Squadrons / Units Menu', group: 'Squadrons / Units' },
  viewUnitDetails: { label: 'Unit Night Count State', group: 'Squadrons / Units' },
  editUnitDisposals: { label: 'Unit Disposals & Remarks', group: 'Squadrons / Units' },
  manageNominalRoll: { label: 'Nominal Roll (Add / Edit / Disposal)', group: 'Squadrons / Units' },
  deleteNominalRollAirman: { label: 'Delete Airman from Nominal Roll', group: 'Squadrons / Units' },
  viewUnitUpdateLog: { label: 'Unit Update Log', group: 'Squadrons / Units' },
  accessSettings: { label: 'Settings Access', group: 'Settings' },
  settingsTheme: { label: 'Theme & Appearance', group: 'Settings' },
  manageWingsAndUnits: { label: 'Wings & Units Management', group: 'Settings' },
  manageUsers: { label: 'User Management & PINs', group: 'Settings' },
  settingsPermissions: { label: 'Access Control View', group: 'Settings' },
  settingsHistory: { label: 'Login History', group: 'Settings' },
  manageCloudAndNotice: { label: 'Database Cloud Sync', group: 'Settings' },
  settingsNotice: { label: 'App Notice Management', group: 'Settings' },
};

const ROLE_OPTIONS: UserRole[] = ['OWNER', 'SUPER_ADMIN', 'ADMIN', 'USER'];

export const MasterControlCenterModal: React.FC<MasterControlCenterModalProps> = ({
  isOpen,
  isUnlocked,
  isMasterSession,
  masterAuthConfig,
  masterCloudSyncStatus,
  onUnlockChange,
  onClose,
  onSaveMasterAuth,
  onActivateMasterAccess,
  onDeactivateMasterAccess,
  onImpersonateUser,
  dayState,
  wings,
  operator,
  operatorRole,
  rolePermissions,
  onSaveRolePermissions,
  onUpdateUserProfile,
  onEnableAirman,
  onDeleteAirman,
  onOpenSettingsTab,
  onNavigateTarget,
  onSyncNowToCloud,
  onPullLatestFromCloud,
  onBackupRestored,
  appNotice,
  onSaveAppNotice,
  loginHistory,
  onClearLoginHistory,
}) => {
  const [activeTab, setActiveTab] = useState<MasterTabId>('overview');

  // Gate Login state (when masterAuthConfig exists)
  const [loginUserId, setLoginUserId] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [showLoginPin, setShowLoginPin] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  // First-time setup state (when masterAuthConfig is null)
  const [setupUserId, setSetupUserId] = useState('');
  const [setupPin, setSetupPin] = useState('');
  const [setupConfirmPin, setSetupConfirmPin] = useState('');
  const [showSetupPins, setShowSetupPins] = useState(false);
  const [ownerAuthBd, setOwnerAuthBd] = useState('');
  const [ownerAuthPin, setOwnerAuthPin] = useState('');

  // Credentials update state (when unlocked)
  const [nextMasterId, setNextMasterId] = useState('');
  const [nextMasterPin, setNextMasterPin] = useState('');
  const [nextMasterConfirmPin, setNextMasterConfirmPin] = useState('');
  const [showUpdatePins, setShowUpdatePins] = useState(false);
  const [credStatus, setCredStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [isSavingCreds, setIsSavingCreds] = useState(false);

  // Access Control tab state
  const [selectedConfigRole, setSelectedConfigRole] = useState<ConfigurableRole>('SUPER_ADMIN');

  // User Directory tab state
  const [userSearch, setUserSearch] = useState('');
  const [editingPins, setEditingPins] = useState<Record<string, string>>({});
  const [userActionNote, setUserActionNote] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Data / Cloud / Notice tab state
  const [cloudStatus, setCloudStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [isSyncBusy, setIsSyncBusy] = useState(false);
  const [noticeDraft, setNoticeDraft] = useState(appNotice);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [backupMessage, setBackupMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const allAirmen = useMemo(() => getAllAirmenAcrossUnits(dayState, wings), [dayState, wings]);
  const allUnits = useMemo(() => getAllConfiguredUnits(wings), [wings]);

  // Owners who already set a custom PIN in User Management
  const ownersWithCustomPin = useMemo(
    () =>
      allAirmen.filter(
        (a) =>
          (a.role === 'OWNER' || a.bdNo?.trim() === '474455') &&
          Boolean((a.adminPin || '').trim())
      ),
    [allAirmen]
  );

  const filteredAirmen = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return allAirmen;
    return allAirmen.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.rank.toLowerCase().includes(q) ||
        (a.bdNo || '').toLowerCase().includes(q) ||
        (a.unit || '').toLowerCase().includes(q) ||
        (a.role || 'USER').toLowerCase().includes(q) ||
        (a.disabled ? 'disabled' : 'active').includes(q)
    );
  }, [allAirmen, userSearch]);

  if (!isOpen) return null;

  const handleGateLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);
    if (!masterAuthConfig) return;
    if (!loginUserId.trim() || !loginPin.trim()) {
      setGateError('Enter both Master User ID and Master PIN.');
      return;
    }
    setIsVerifying(true);
    try {
      const ok = await verifyMasterCredentials(masterAuthConfig, loginUserId, loginPin);
      if (!ok) {
        setGateError('Invalid Master User ID or PIN.');
        return;
      }
      setLoginPin('');
      onUnlockChange(true);
      onActivateMasterAccess(masterAuthConfig.userId);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleFirstTimeSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);

    const cleanId = setupUserId.trim();
    const cleanPin = setupPin.trim();
    const cleanConfirm = setupConfirmPin.trim();

    if (cleanId.length < 3 || cleanId.length > 40) {
      setGateError('Master User ID must be between 3 and 40 characters.');
      return;
    }
    if (cleanPin.length < 4) {
      setGateError('Master PIN must be at least 4 characters.');
      return;
    }
    if (cleanPin !== cleanConfirm) {
      setGateError('Master PIN and Confirm PIN do not match.');
      return;
    }

    if (ownersWithCustomPin.length > 0 && operatorRole !== 'OWNER') {
      const cleanOwnerBd = ownerAuthBd.trim();
      const cleanOwnerPin = ownerAuthPin.trim();
      const matchedOwner = ownersWithCustomPin.find(
        (a) => (a.bdNo || '').trim() === cleanOwnerBd && (a.adminPin || '').trim() === cleanOwnerPin
      );
      if (!matchedOwner) {
        setGateError(
          'An Owner account with a custom PIN exists. Enter valid Owner BD No & Owner PIN to authorize Master setup.'
        );
        return;
      }
    }

    setIsVerifying(true);
    try {
      const config = await createMasterAuthConfig(cleanId, cleanPin);
      await onSaveMasterAuth(config);
      setSetupPin('');
      setSetupConfirmPin('');
      setOwnerAuthPin('');
      onUnlockChange(true);
      onActivateMasterAccess(config.userId);
    } catch (err) {
      setGateError(err instanceof Error ? err.message : 'Failed to initialize Master credentials.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleUpdateMasterCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredStatus(null);
    const targetId = (nextMasterId.trim() || masterAuthConfig?.userId || '').trim();
    const cleanPin = nextMasterPin.trim();
    const cleanConfirm = nextMasterConfirmPin.trim();

    if (targetId.length < 3 || targetId.length > 40) {
      setCredStatus({ ok: false, text: 'Master User ID must be 3 to 40 characters.' });
      return;
    }
    if (cleanPin.length < 4) {
      setCredStatus({ ok: false, text: 'New Master PIN must be at least 4 characters.' });
      return;
    }
    if (cleanPin !== cleanConfirm) {
      setCredStatus({ ok: false, text: 'Master PIN confirmation does not match.' });
      return;
    }

    setIsSavingCreds(true);
    try {
      const config = await createMasterAuthConfig(targetId, cleanPin);
      const syncResult = await onSaveMasterAuth(config);
      setNextMasterId('');
      setNextMasterPin('');
      setNextMasterConfirmPin('');
      onActivateMasterAccess(config.userId);
      setCredStatus({
        ok: true,
        text: syncResult.synced
          ? `Master credentials updated (${config.userId}) & synced to Cloud.`
          : `Master credentials updated (${config.userId}) and saved locally.`,
      });
    } catch (err) {
      setCredStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not update credentials.',
      });
    } finally {
      setIsSavingCreds(false);
    }
  };

  const setPermissionLevel = (key: RolePermissionKey, level: PermissionLevel) => {
    const next: RolePermissionsConfig = {
      ...rolePermissions,
      [selectedConfigRole]: {
        ...rolePermissions[selectedConfigRole],
        [key]: level,
      },
    };
    onSaveRolePermissions(next);
  };

  const applyRolePreset = (preset: 'allManage' | 'allView' | 'reset') => {
    if (preset === 'reset') {
      const next: RolePermissionsConfig = {
        ...rolePermissions,
        [selectedConfigRole]: { ...DEFAULT_ROLE_PERMISSIONS[selectedConfigRole] },
      };
      onSaveRolePermissions(next);
      return;
    }
    const targetLevel: PermissionLevel = preset === 'allManage' ? 'manage' : 'view';
    const updatedMap = { ...rolePermissions[selectedConfigRole] };
    ALL_PERMISSION_KEYS.forEach((k) => {
      if (
        preset === 'allManage' &&
        (k === 'viewUpdateLog' || k === 'viewUnitUpdateLog' || k === 'settingsPermissions')
      ) {
        updatedMap[k] = 'view';
      } else {
        updatedMap[k] = targetLevel;
      }
    });
    onSaveRolePermissions({
      ...rolePermissions,
      [selectedConfigRole]: updatedMap,
    });
  };

  const handleDownloadBackup = () => {
    try {
      const jsonText = exportAllNightCountBackup();
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `night-count-backup-${dayState.date}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupMessage({ ok: true, text: 'Full backup JSON downloaded successfully.' });
    } catch (err) {
      setBackupMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Backup export failed.',
      });
    }
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importNightCountBackup(text);
      onBackupRestored();
      setBackupMessage({
        ok: true,
        text: `Restored ${res.importedDates} date records & settings from backup.`,
      });
    } catch (err) {
      setBackupMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Invalid backup JSON file.',
      });
    }
  };

  // ======================== LOCKED GATE UI ========================
  if (!isUnlocked) {
    const isSetupMode = !masterAuthConfig;

    return (
      <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
        <div className="w-full max-w-md bg-[#0d1728] border border-amber-500/40 rounded-2xl shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 bg-[#09111f] border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center">
                <Crown className="w-5 h-5 text-amber-400" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold tracking-wider uppercase text-white">
                  Master Control Center
                </h2>
                <p className="text-[11px] text-amber-300/80">
                  {isSetupMode ? 'First-Time Master Initialization' : 'Restricted Command Access'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Master Control Center"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 sm:p-6">
            {gateError && (
              <div className="mb-4 flex items-start gap-2 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{gateError}</span>
              </div>
            )}

            {isSetupMode ? (
              <form onSubmit={handleFirstTimeSetup} className="space-y-3.5">
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 leading-relaxed">
                  Master User ID & PIN is not set up yet. Configure your Master credentials now to
                  unlock full command access across the entire application.
                </div>

                {ownersWithCustomPin.length > 0 && operatorRole !== 'OWNER' && (
                  <div className="p-3 rounded-xl bg-[#09111f] border border-slate-700/80 space-y-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Owner Authorization Required</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Owner BD No"
                        value={ownerAuthBd}
                        onChange={(e) => setOwnerAuthBd(e.target.value)}
                        className="w-full bg-[#0b1424] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                      <input
                        type="password"
                        placeholder="Owner Custom PIN"
                        value={ownerAuthPin}
                        onChange={(e) => setOwnerAuthPin(e.target.value)}
                        className="w-full bg-[#0b1424] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                    Master User ID
                  </label>
                  <input
                    type="text"
                    value={setupUserId}
                    onChange={(e) => setSetupUserId(e.target.value)}
                    placeholder="e.g. MASTER01 or 6-digit BD No"
                    maxLength={40}
                    autoFocus
                    className="w-full bg-[#08101e] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      Master PIN
                    </label>
                    <input
                      type={showSetupPins ? 'text' : 'password'}
                      value={setupPin}
                      onChange={(e) => setSetupPin(e.target.value)}
                      placeholder="Min 4 chars"
                      maxLength={24}
                      className="w-full bg-[#08101e] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white tracking-wider focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      Confirm PIN
                    </label>
                    <input
                      type={showSetupPins ? 'text' : 'password'}
                      value={setupConfirmPin}
                      onChange={(e) => setSetupConfirmPin(e.target.value)}
                      placeholder="Repeat PIN"
                      maxLength={24}
                      className="w-full bg-[#08101e] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white tracking-wider focus:outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showSetupPins}
                    onChange={(e) => setShowSetupPins(e.target.checked)}
                    className="rounded border-slate-600"
                  />
                  <span>Show PIN characters</span>
                </label>

                <button
                  type="submit"
                  disabled={isVerifying}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{isVerifying ? 'Saving...' : 'Save Master Credentials & Open'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleGateLogin} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                    Master User ID
                  </label>
                  <input
                    type="text"
                    value={loginUserId}
                    onChange={(e) => {
                      setLoginUserId(e.target.value);
                      setGateError(null);
                    }}
                    placeholder="Enter Master User ID"
                    autoFocus
                    className="w-full bg-[#08101e] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white tracking-wide focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                    Master PIN
                  </label>
                  <div className="relative">
                    <input
                      type={showLoginPin ? 'text' : 'password'}
                      value={loginPin}
                      onChange={(e) => {
                        setLoginPin(e.target.value);
                        setGateError(null);
                      }}
                      placeholder="Enter Master PIN"
                      className="w-full bg-[#08101e] border border-slate-700 rounded-xl pl-3.5 pr-10 py-2.5 text-sm font-semibold text-white tracking-widest focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowLoginPin((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showLoginPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isVerifying}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Unlock className="w-4 h-4" />
                  <span>{isVerifying ? 'Verifying...' : 'Unlock Master Control Center'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ======================== UNLOCKED MASTER DASHBOARD ========================
  const navTabs: { id: MasterTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview', icon: Crown },
    { id: 'access', label: 'Access Rules', icon: Lock },
    { id: 'users', label: 'Users & PINs', icon: Users },
    { id: 'data', label: 'Cloud & Backup', icon: Database },
    { id: 'credentials', label: 'Master ID / PIN', icon: KeyRound },
  ];

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <div className="w-full max-w-5xl max-h-[92vh] bg-[#0d1728] border border-amber-500/40 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 bg-[#09111f] border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold tracking-wider uppercase text-white">
                  Master Control Center
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
                    isMasterSession
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  }`}
                >
                  {isMasterSession ? 'FULL ACCESS ACTIVE' : 'STANDBY'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                Master ID: <span className="text-amber-300 font-semibold">{masterAuthConfig?.userId || 'Not Set'}</span>
                {' · '}Active Role: <span className="text-emerald-300 font-semibold">{operatorRole}</span>
                {operator ? ` (${operator.rank} ${operator.name})` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isMasterSession ? (
              <button
                type="button"
                onClick={onDeactivateMasterAccess}
                className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Power className="w-3.5 h-3.5" />
                <span>Deactivate Master Mode</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onActivateMasterAccess(masterAuthConfig?.userId || 'MASTER')}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Activate Full Access</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onUnlockChange(false)}
              title="Lock Master Control Center"
              className="px-2.5 py-1.5 rounded-lg bg-[#101c31] hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Lock</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Master Control Center"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 px-4 sm:px-6 py-2.5 bg-[#0b1424] border-b border-slate-800 overflow-x-auto shrink-0">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer border ${
                  active
                    ? 'bg-amber-500 border-amber-400 text-slate-950'
                    : 'bg-[#101c31] border-slate-700/80 text-slate-300 hover:text-white hover:border-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {activeTab === 'overview' && (
            <div className="space-y-5">
              {/* Master Full Access Banner */}
              <div className="p-4 rounded-xl bg-[#09111f] border border-emerald-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Unrestricted OWNER Command Elevation</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    When Full Access is active, all Wings, Squadrons/Units, Nominal Rolls, Quick Edit
                    Sqn Counts, Access Control rules, User PINs, Exports, and Cloud Sync are unlocked.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onActivateMasterAccess(masterAuthConfig?.userId || 'MASTER');
                    onClose();
                  }}
                  className="px-4 py-2 rounded-xl bg-[#00c853] hover:bg-[#00e05d] text-slate-950 font-extrabold text-xs uppercase tracking-wider shrink-0 cursor-pointer"
                >
                  Enter App with Full Access
                </button>
              </div>

              {/* System Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-[#09111f] border border-slate-800">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Wings / Units
                  </div>
                  <div className="text-lg font-extrabold text-white mt-1 tabular-nums">
                    {wings.length} / {allUnits.length}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#09111f] border border-slate-800">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Total Personnel
                  </div>
                  <div className="text-lg font-extrabold text-emerald-400 mt-1 tabular-nums">
                    {allAirmen.length}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#09111f] border border-slate-800">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Active Disposals ({dayState.formattedDisplayDate})
                  </div>
                  <div className="text-lg font-extrabold text-amber-400 mt-1 tabular-nums">
                    {(dayState.disposals || []).length}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#09111f] border border-slate-800">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Update Logs Today
                  </div>
                  <div className="text-lg font-extrabold text-sky-400 mt-1 tabular-nums">
                    {(dayState.updateLogs || []).length}
                  </div>
                </div>
              </div>

              {/* Quick Launch Settings */}
              <div className="bg-[#09111f] border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <Settings className="w-4 h-4 text-amber-400" />
                  <span>Direct Settings Jump</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(
                    [
                      ['wings', 'Wings & Units'],
                      ['users', 'User Management'],
                      ['permissions', 'Access Control'],
                      ['history', 'Login History'],
                      ['sync', 'Cloud Sync'],
                      ['notice', 'App Notice'],
                    ] as [SettingsTabId, string][]
                  ).map(([tabId, label]) => (
                    <button
                      key={tabId}
                      type="button"
                      onClick={() => {
                        onActivateMasterAccess(masterAuthConfig?.userId || 'MASTER');
                        onClose();
                        onOpenSettingsTab(tabId);
                      }}
                      className="px-3 py-2 rounded-lg bg-[#101c31] hover:bg-[#172845] border border-slate-700/80 text-xs font-semibold text-slate-200 text-left cursor-pointer transition-colors"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Direct Wing & Unit Navigation */}
              <div className="bg-[#09111f] border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-400" />
                  <span>Jump to Wing or Squadron / Unit</span>
                </div>
                <div className="space-y-2.5">
                  {wings.map((w) => (
                    <div key={w.id} className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onActivateMasterAccess(masterAuthConfig?.userId || 'MASTER');
                          onNavigateTarget(w.name, w.id);
                          onClose();
                        }}
                        className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold cursor-pointer"
                      >
                        {w.name} ({w.shortName})
                      </button>
                      <div className="flex flex-wrap gap-1.5 pl-2">
                        {w.units.map((u) => (
                          <button
                            key={u}
                            type="button"
                            onClick={() => {
                              onActivateMasterAccess(masterAuthConfig?.userId || 'MASTER');
                              onNavigateTarget(u, w.id);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded-md bg-[#101c31] hover:bg-[#172845] border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                          >
                            {u}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'access' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['SUPER_ADMIN', 'ADMIN', 'USER', 'GUEST'] as ConfigurableRole[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setSelectedConfigRole(r)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border ${
                        selectedConfigRole === r
                          ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                          : 'bg-[#101c31] border-slate-700 text-slate-300 hover:text-white'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyRolePreset('allManage')}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold cursor-pointer"
                  >
                    All Manage
                  </button>
                  <button
                    type="button"
                    onClick={() => applyRolePreset('allView')}
                    className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[11px] font-bold cursor-pointer"
                  >
                    All View
                  </button>
                  <button
                    type="button"
                    onClick={() => applyRolePreset('reset')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#101c31] border border-slate-700 text-slate-300 text-[11px] font-bold cursor-pointer"
                  >
                    Reset Default
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {ALL_PERMISSION_KEYS.map((key) => {
                  const meta = PERMISSION_LABELS[key];
                  const level = rolePermissions[selectedConfigRole]?.[key] || 'hide';
                  const viewOnlyKey =
                    key === 'viewUpdateLog' ||
                    key === 'viewUnitUpdateLog' ||
                    key === 'settingsPermissions';
                  const options: PermissionLevel[] = viewOnlyKey
                    ? ['hide', 'view']
                    : ['hide', 'view', 'manage'];

                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#09111f] border border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{meta.label}</div>
                        <div className="text-[10px] text-slate-400">{meta.group}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {options.map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setPermissionLevel(key, lvl)}
                            className={`px-2 py-1 rounded text-[10px] font-bold uppercase cursor-pointer border ${
                              level === lvl
                                ? lvl === 'manage'
                                  ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                  : lvl === 'view'
                                    ? 'bg-sky-500 border-sky-400 text-slate-950'
                                    : 'bg-rose-500/80 border-rose-400 text-white'
                                : 'bg-[#101c31] border-slate-700 text-slate-400 hover:text-white'
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'users' && (
            <div className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search by Name, Rank, BD No, Unit, or Role..."
                    className="w-full bg-[#09111f] border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div className="text-xs text-slate-400 font-semibold">
                  Showing {filteredAirmen.length} of {allAirmen.length} personnel
                </div>
              </div>

              {userActionNote && (
                <div className="px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs flex items-center justify-between">
                  <span>{userActionNote}</span>
                  <button
                    type="button"
                    onClick={() => setUserActionNote(null)}
                    className="text-emerald-200 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="space-y-2 max-h-[52vh] overflow-y-auto pr-1">
                {filteredAirmen.map((airman) => {
                  const effectiveRole: UserRole =
                    airman.role || (airman.bdNo?.trim() === '474455' ? 'OWNER' : 'USER');
                  const pinValue =
                    editingPins[airman.id] !== undefined
                      ? editingPins[airman.id]
                      : airman.adminPin || '';

                  return (
                    <div
                      key={`${airman.unit}-${airman.id}`}
                      className={`flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 p-3 rounded-xl bg-[#09111f] border ${
                        airman.disabled ? 'border-amber-500/45 bg-amber-950/15' : 'border-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-white">
                            {airman.rank} {airman.name}
                          </span>
                          <span className="text-[11px] font-semibold text-emerald-400 tabular-nums">
                            BD/{airman.bdNo || 'N/A'}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-[#101c31] border border-slate-700 text-slate-300">
                            {airman.unit}
                          </span>
                          {airman.disabled && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-amber-300 font-extrabold uppercase">
                              DISABLED
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Trade: {airman.trade || '-'} · Flight: {airman.flight || '-'}
                          {airman.adminPin ? ' · Custom PIN Set' : ''}
                          {airman.disabled && airman.disabledBy
                            ? ` · Disabled by ${airman.disabledBy}`
                            : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {airman.disabled && onEnableAirman && (
                          <button
                            type="button"
                            onClick={() => {
                              const res = onEnableAirman(airman.unit, airman.id);
                              setUserActionNote(res.message);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
                          >
                            <UserCheck className="w-3 h-3" />
                            <span>Enable</span>
                          </button>
                        )}

                        <select
                          aria-label={`Role for ${airman.name}`}
                          value={effectiveRole}
                          onChange={(e) => {
                            const nextRole = e.target.value as UserRole;
                            onUpdateUserProfile(airman.unit, airman.id, { role: nextRole });
                            setUserActionNote(
                              `Updated ${airman.rank} ${airman.name} role to ${nextRole}.`
                            );
                          }}
                          className="bg-[#101c31] border border-slate-700 rounded-lg px-2 py-1.5 text-xs font-bold text-white cursor-pointer"
                        >
                          {ROLE_OPTIONS.map((r) => (
                            <option key={r} value={r} className="bg-[#0b1424]">
                              {r}
                            </option>
                          ))}
                        </select>

                        <input
                          type="text"
                          value={pinValue}
                          onChange={(e) =>
                            setEditingPins((prev) => ({ ...prev, [airman.id]: e.target.value }))
                          }
                          placeholder="PIN"
                          maxLength={12}
                          className="w-24 bg-[#101c31] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white tabular-nums focus:outline-none focus:border-amber-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateUserProfile(airman.unit, airman.id, {
                              adminPin: pinValue.trim(),
                            });
                            setUserActionNote(
                              pinValue.trim()
                                ? `Saved login PIN for ${airman.rank} ${airman.name}.`
                                : `Cleared custom PIN for ${airman.rank} ${airman.name}.`
                            );
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-bold cursor-pointer"
                        >
                          Save PIN
                        </button>

                        {!airman.disabled && airman.bdNo && /^\d{6}$/.test(airman.bdNo.trim()) && (
                          <button
                            type="button"
                            onClick={() => {
                              onImpersonateUser(airman);
                              onClose();
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <LogIn className="w-3 h-3" />
                            <span>Login As</span>
                          </button>
                        )}

                        {onDeleteAirman && (
                          <button
                            type="button"
                            onClick={() => {
                              if (confirmDeleteId !== airman.id) {
                                setConfirmDeleteId(airman.id);
                              } else {
                                const res = onDeleteAirman(airman.unit, airman.id);
                                setConfirmDeleteId(null);
                                if (res?.message) {
                                  setUserActionNote(res.message);
                                }
                              }
                            }}
                            title={
                              confirmDeleteId === airman.id
                                ? 'Click again to confirm permanent removal'
                                : 'Remove from Nominal Roll & User Management'
                            }
                            className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                              confirmDeleteId === airman.id
                                ? 'bg-rose-600 border-rose-400 text-white'
                                : 'bg-rose-950/40 hover:bg-rose-900/60 border-rose-700/50 text-rose-300'
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                            {confirmDeleteId === airman.id && <span>Confirm</span>}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'data' && (
            <div className="space-y-4">
              {/* Cloud Sync Controls */}
              <div className="p-4 rounded-xl bg-[#09111f] border border-slate-800 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-400" />
                  <span>Cloud Database Synchronization</span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isSyncBusy}
                    onClick={async () => {
                      setIsSyncBusy(true);
                      setCloudStatus(null);
                      try {
                        await onSyncNowToCloud();
                        setCloudStatus({
                          ok: true,
                          text: 'Uploaded current day state & settings to Cloud.',
                        });
                      } catch (err) {
                        setCloudStatus({
                          ok: false,
                          text: err instanceof Error ? err.message : 'Cloud upload failed.',
                        });
                      } finally {
                        setIsSyncBusy(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    <CloudUpload className="w-4 h-4" />
                    <span>Push Local State to Cloud</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSyncBusy}
                    onClick={async () => {
                      setIsSyncBusy(true);
                      setCloudStatus(null);
                      try {
                        await onPullLatestFromCloud();
                        setCloudStatus({
                          ok: true,
                          text: 'Pulled latest state & settings from Cloud.',
                        });
                      } catch (err) {
                        setCloudStatus({
                          ok: false,
                          text: err instanceof Error ? err.message : 'Cloud pull failed.',
                        });
                      } finally {
                        setIsSyncBusy(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-lg bg-[#101c31] hover:bg-[#172845] border border-slate-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <CloudDownload className="w-4 h-4 text-sky-400" />
                    <span>Pull Latest from Cloud</span>
                  </button>
                </div>
                {cloudStatus && (
                  <div
                    className={`text-xs font-semibold ${
                      cloudStatus.ok ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {cloudStatus.text}
                  </div>
                )}
              </div>

              {/* Backup & Restore */}
              <div className="p-4 rounded-xl bg-[#09111f] border border-slate-800 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-amber-400" />
                  <span>Full JSON Backup & Restore</span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadBackup}
                    className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Full Backup (.json)</span>
                  </button>
                  <label className="px-3.5 py-2 rounded-lg bg-[#101c31] hover:bg-[#172845] border border-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-4 h-4 text-emerald-400" />
                    <span>Restore from Backup (.json)</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleImportBackupFile}
                      className="hidden"
                    />
                  </label>
                </div>
                {backupMessage && (
                  <div
                    className={`text-xs font-semibold ${
                      backupMessage.ok ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {backupMessage.text}
                  </div>
                )}
              </div>

              {/* Notice & History */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-[#09111f] border border-slate-800 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-amber-400" />
                    <span>Global App Notice</span>
                  </div>
                  <textarea
                    rows={3}
                    value={noticeDraft}
                    onChange={(e) => setNoticeDraft(e.target.value)}
                    placeholder="Write operational notice shown to all signed-in users..."
                    maxLength={500}
                    className="w-full bg-[#08101e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSaveAppNotice(noticeDraft)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Publish Notice</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNoticeDraft('');
                        onSaveAppNotice('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#101c31] border border-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#09111f] border border-slate-800 space-y-2.5 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                      <History className="w-4 h-4 text-sky-400" />
                      <span>Login Audit History</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1.5">
                      Currently recording <span className="text-white font-bold">{loginHistory.length}</span>{' '}
                      recent login entries across devices.
                    </p>
                  </div>

                  {!confirmClearHistory ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(true)}
                      className="self-start px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear Login History</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClearLoginHistory();
                          setConfirmClearHistory(false);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                      >
                        Confirm Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(false)}
                        className="px-3 py-1.5 rounded-lg bg-[#101c31] border border-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'credentials' && (
            <div className="max-w-xl space-y-4">
              <div className="p-4 rounded-xl bg-[#09111f] border border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                    <Shield className="w-4 h-4 text-amber-400" />
                    <span>Active Master Account Status</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      masterCloudSyncStatus === 'synced'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                    }`}
                  >
                    {masterCloudSyncStatus === 'synced' ? 'Cloud Synced' : 'Local Storage Active'}
                  </span>
                </div>
                <div className="text-xs text-slate-300 space-y-1">
                  <div>
                    Current Master User ID:{' '}
                    <span className="font-bold text-white">{masterAuthConfig?.userId || 'Unset'}</span>
                  </div>
                  {masterAuthConfig?.updatedAtIso && (
                    <div className="text-slate-400">
                      Last Updated: {new Date(masterAuthConfig.updatedAtIso).toLocaleString()}
                    </div>
                  )}
                  {masterCloudSyncStatus === 'local-only' && (
                    <div className="flex items-start gap-1.5 text-[11px] text-amber-300/90 pt-1">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Saved securely on this browser (PBKDF2-SHA256 salted hash). Deploy updated
                        firestore.rules to enable cross-device Cloud sync for Master credentials.
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <form
                onSubmit={handleUpdateMasterCredentials}
                className="p-4 rounded-xl bg-[#09111f] border border-slate-800 space-y-3"
              >
                <div className="text-xs font-bold uppercase tracking-wider text-white">
                  Update Master User ID & Master PIN
                </div>

                {credStatus && (
                  <div
                    className={`flex items-start gap-2 p-2.5 rounded-lg text-xs border ${
                      credStatus.ok
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    }`}
                  >
                    {credStatus.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{credStatus.text}</span>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Master User ID (leave blank to keep {masterAuthConfig?.userId || 'current'})
                  </label>
                  <input
                    type="text"
                    value={nextMasterId}
                    onChange={(e) => setNextMasterId(e.target.value)}
                    placeholder={masterAuthConfig?.userId || 'Enter Master User ID'}
                    maxLength={40}
                    className="w-full bg-[#08101e] border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      New Master PIN
                    </label>
                    <input
                      type={showUpdatePins ? 'text' : 'password'}
                      value={nextMasterPin}
                      onChange={(e) => setNextMasterPin(e.target.value)}
                      placeholder="Min 4 chars"
                      maxLength={24}
                      className="w-full bg-[#08101e] border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Confirm New PIN
                    </label>
                    <input
                      type={showUpdatePins ? 'text' : 'password'}
                      value={nextMasterConfirmPin}
                      onChange={(e) => setNextMasterConfirmPin(e.target.value)}
                      placeholder="Confirm PIN"
                      maxLength={24}
                      className="w-full bg-[#08101e] border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showUpdatePins}
                    onChange={(e) => setShowUpdatePins(e.target.checked)}
                    className="rounded border-slate-600"
                  />
                  <span>Show PIN characters</span>
                </label>

                <div>
                  <button
                    type="submit"
                    disabled={isSavingCreds}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-xs uppercase tracking-wider cursor-pointer"
                  >
                    {isSavingCreds ? 'Updating...' : 'Save New Master Credentials'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
