import { AiAllowance } from './AiAllowance';
import { triggerMealQueueSync } from '../utils/mealQueue';
import React, { useState, useEffect } from 'react';
import {
  X,
  Download,
  Upload,
  RotateCcw,
  Key,
  Check,
  Archive,
  HardDrive,
  RefreshCw,
  Bell,
  Plus,
  Trash2,
  Activity,
} from 'lucide-react';
import {
  exportAyuDatabase,
  importAyuDatabase,
  createWeeklySnapshot,
  restoreWeeklySnapshot,
  getMainStorageTelemetry,
  db,
} from '../db';
import { initializeDatabaseSeed } from '../db/seed';
import { NotificationRule, WeeklySnapshot } from '../types';
import {
  getCloudflareConfig,
  saveCloudflareConfig,
  checkCloudflareModel,
} from '../utils/cloudflareAi';
import { getAiUsageStats } from '../utils/aiRateLimiter';
import {
  getLastMealAuditState,
  runMealAuditForDate,
  undoLastMealAudit,
} from '../utils/mealAudit';
import {
  loadNotificationRules,
  saveNotificationRules,
  syncNotificationsToNative,
  triggerTestNotification,
} from '../utils/notifications';

interface SettingsModalProps {
  onClose: () => void;
  onRefresh: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose, onRefresh }) => {
  const initialCf = getCloudflareConfig();
  const [cfAccountId, setCfAccountId] = useState(initialCf.accountId);
  const [cfApiToken, setCfApiToken] = useState(initialCf.apiToken);
  const [cfVisionModel, setCfVisionModel] = useState(initialCf.visionModel);
  const [cfTextModel, setCfTextModel] = useState(initialCf.textModel);
  const [checkingModels, setCheckingModels] = useState(false);
  const [modelChecks, setModelChecks] = useState<string[]>([]);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [auditRunning, setAuditRunning] = useState(false);
  const [auditState, setAuditState] = useState(() => getLastMealAuditState());
  const [auditStatus, setAuditStatus] = useState<string | null>(null);
  const usageStats = getAiUsageStats();

  const handleRunAuditNow = async () => {
    if (auditRunning) return;
    setAuditRunning(true);
    setAuditStatus('Cross-checking yesterday’s meals...');
    try {
      const res = await runMealAuditForDate();
      setAuditState(getLastMealAuditState());
      if (!res) {
        setAuditStatus('Skipped (check internet, Cloudflare keys, or remaining AI cap).');
      } else {
        setAuditStatus(res.summary);
        if (res.updatedCount > 0) onRefresh();
      }
    } catch {
      setAuditStatus('Cross-check failed. Try again later.');
    } finally {
      setAuditRunning(false);
    }
  };

  const handleUndoAudit = async () => {
    const { restoredCount, targetDate } = await undoLastMealAudit();
    setAuditState(getLastMealAuditState());
    if (restoredCount > 0) {
      setAuditStatus(`Restored ${restoredCount} meal${restoredCount > 1 ? 's' : ''} (${targetDate}) to pre-override values.`);
      onRefresh();
    } else {
      setAuditStatus('Nothing to undo from the latest cross-check.');
    }
  };

  // Notifications state
  const [notifRules, setNotifRules] = useState<NotificationRule[]>(() => loadNotificationRules());
  const [showAddNotif, setShowAddNotif] = useState(false);
  const [newEmoji, setNewEmoji] = useState('🔔');
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newTime, setNewTime] = useState('10:00');
  const [notifStatus, setNotifStatus] = useState<string | null>(null);
  const [healthStatus, setHealthStatus] = useState<string | null>(null);

  // Two-Tier Storage State
  const [snapshots, setSnapshots] = useState<WeeklySnapshot[]>([]);
  const [storageStats, setStorageStats] = useState<{
    mainBytes: number;
    snapshotBytes: number;
    imageAttachments: number;
    snapshotCount: number;
  }>({ mainBytes: 0, snapshotBytes: 0, imageAttachments: 0, snapshotCount: 0 });
  const [isSnapshotting, setIsSnapshotting] = useState(false);

  const loadStorageInfo = async () => {
    const list = await db.weekly_snapshots.orderBy('created_at').reverse().toArray();
    setSnapshots(list);
    const stats = await getMainStorageTelemetry();
    setStorageStats(stats);
  };

  useEffect(() => {
    loadStorageInfo();
    const onMessage = (event: MessageEvent) => {
      try {
        const parsed = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (parsed?.type === 'AYU_NOTIF_STATUS' && parsed.message) {
          setNotifStatus(parsed.message);
        } else if (parsed?.type === 'AYU_HEALTH_CONNECT_STATUS' && parsed.message) {
          setHealthStatus(parsed.message);
        }
      } catch {
        // Ignore unrelated messages
      }
    };
    window.addEventListener('message', onMessage);
    syncNotificationsToNative(notifRules);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const handleSaveCloudflare = () => {
    saveCloudflareConfig({
      accountId: cfAccountId,
      apiToken: cfApiToken,
      visionModel: cfVisionModel,
      textModel: cfTextModel,
    });
    triggerMealQueueSync(true);
    setModelChecks([]);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2000);
  };

  const handleCheckModels = async () => {
    setCheckingModels(true);
    setModelChecks([]);
    const config = { accountId: cfAccountId, apiToken: cfApiToken, visionModel: cfVisionModel, textModel: cfTextModel };
    let passed = true;
    for (const vision of [false, true]) {
      try {
        const result = await checkCloudflareModel(config, vision);
        setModelChecks((previous) => [...previous, result]);
      } catch (error) {
        passed = false;
        setModelChecks((previous) => [...previous, `${vision ? 'Photo' : 'Text'}: ${error instanceof Error ? error.message : 'Check failed'}`]);
      }
    }
    if (passed) {
      saveCloudflareConfig(config);
      triggerMealQueueSync(true);
    }
    setCheckingModels(false);
  };

  const updateNotifRule = (id: string, patch: Partial<NotificationRule>) => {
    const updated = notifRules.map((r) => (r.id === id ? { ...r, ...patch } : r));
    setNotifRules(updated);
    saveNotificationRules(updated);
  };

  const handleAddNotif = () => {
    if (!newTitle.trim()) return;
    const [hStr, mStr] = newTime.split(':');
    const rule: NotificationRule = {
      id: `custom_${Date.now()}`,
      emoji: newEmoji.trim() || '🔔',
      title: newTitle.trim(),
      body: newBody.trim() || 'Ayu daily reminder',
      hour: Math.min(23, Math.max(0, parseInt(hStr || '10', 10) || 10)),
      minute: Math.min(59, Math.max(0, parseInt(mStr || '0', 10) || 0)),
      enabled: true,
      isCustom: true,
    };
    const updated = [...notifRules, rule];
    setNotifRules(updated);
    saveNotificationRules(updated);
    setNewTitle('');
    setNewBody('');
    setShowAddNotif(false);
  };

  const handleDeleteNotif = (id: string) => {
    const updated = notifRules.filter((r) => r.id !== id);
    setNotifRules(updated);
    saveNotificationRules(updated);
  };

  const handleTriggerHealthSync = () => {
    const rnWebView = (
      window as unknown as { ReactNativeWebView?: { postMessage: (msg: string) => void } }
    )?.ReactNativeWebView;
    if (rnWebView && typeof rnWebView.postMessage === 'function') {
      rnWebView.postMessage(JSON.stringify({ type: 'AYU_REQUEST_HEALTH_SYNC' }));
      setImportStatus('Requested Google Health Connect sync...');
    } else {
      setImportStatus('Health Connect sync runs on the Android app.');
    }
    setTimeout(() => setImportStatus(null), 3000);
  };

  const handleCreateSnapshot = async () => {
    setIsSnapshotting(true);
    try {
      await createWeeklySnapshot();
      await loadStorageInfo();
      setImportStatus('Compressed weekly snapshot created safely in local storage.');
      setTimeout(() => setImportStatus(null), 3000);
    } catch (err: any) {
      setImportStatus(`Snapshot failed: ${err.message}`);
    } finally {
      setIsSnapshotting(false);
    }
  };

  const handleRestoreSnapshot = async (id?: number) => {
    if (!id) return;
    if (confirm('Restore this weekly snapshot into your main working set?')) {
      try {
        await restoreWeeklySnapshot(id);
        onRefresh();
        await loadStorageInfo();
        setImportStatus('Restored snapshot into working memory.');
        setTimeout(() => setImportStatus(null), 3000);
      } catch (err: any) {
        setImportStatus(`Restore failed: ${err.message}`);
      }
    }
  };

  const handleExportBackup = async () => {
    const jsonStr = await exportAyuDatabase();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ayu_full_vault_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        await importAyuDatabase(text);
        setImportStatus('Complete database restored.');
        onRefresh();
        await loadStorageInfo();
        setTimeout(() => setImportStatus(null), 3000);
      } catch (err: any) {
        setImportStatus(`Restore failed: ${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  const handleResetDefaults = async () => {
    if (confirm('Reset Ayu database to clean default seed data?')) {
      await initializeDatabaseSeed(true);
      onRefresh();
      onClose();
    }
  };

  const formatKB = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="full-screen-sheet w-full max-w-[430px] h-[100dvh] bg-cream-100 p-5 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-4 shrink-0">
          <h3 className="text-lg font-extrabold text-ink">Settings & Vault</h3>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-white border border-cream-200 text-ink-mute hover:text-ink"
          >
            <X size={18} />
          </button>
        </div>

        <div className="settings-scroll flex-1 min-h-0 overflow-y-auto space-y-4 pr-0.5">
          {/* Storage Tiers */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-white p-3 rounded-2xl border border-cream-200">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink-mute mb-1">
                <HardDrive size={15} className="text-coral" />
                <span>Main</span>
              </div>
              <b className="text-base font-mono text-ink block">{formatKB(storageStats.mainBytes)}</b>
              <span className="text-xs text-coral font-medium">
                {storageStats.imageAttachments} photos
              </span>
            </div>

            <div className="bg-white p-3 rounded-2xl border border-cream-200">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink-mute mb-1">
                <Archive size={15} className="text-sky" />
                <span>Archive</span>
              </div>
              <b className="text-base font-mono text-ink block">{formatKB(storageStats.snapshotBytes)}</b>
              <span className="text-xs text-sky font-medium">
                {storageStats.snapshotCount} snapshots
              </span>
            </div>
          </div>

          {/* Snapshots */}
          <div className="bg-white p-3.5 rounded-2xl border border-cream-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-ink flex items-center gap-1.5">
                <Archive size={16} className="text-sky" />
                <span>Snapshots</span>
              </span>
              <button
                onClick={handleCreateSnapshot}
                disabled={isSnapshotting}
                className="px-3 py-1.5 bg-coral hover:bg-coral-hover text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
              >
                {isSnapshotting ? 'Saving...' : '+ Snapshot'}
              </button>
            </div>

            {snapshots.length === 0 ? (
              <div className="p-2.5 text-center border border-dashed border-cream-200 rounded-xl text-xs text-ink-mute">
                No snapshots yet
              </div>
            ) : (
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {snapshots.map((s) => (
                  <div
                    key={s.id}
                    className="p-2.5 bg-cream-100 border border-cream-200 rounded-xl flex items-center justify-between"
                  >
                    <div>
                      <b className="text-ink block text-[13px] leading-tight">{s.week_label}</b>
                      <span className="text-xs font-mono text-ink-mute">
                        {formatKB(s.compressed_bytes)} · {s.ratio_percent}%
                      </span>
                    </div>
                    <button
                      onClick={() => handleRestoreSnapshot(s.id)}
                      className="px-2.5 py-1 bg-white border border-cream-200 text-sky hover:text-ink rounded-lg text-xs font-bold"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Backup Export/Import */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={handleExportBackup}
              className="py-3 px-3 bg-white hover:bg-cream-200/40 border border-cream-200 rounded-2xl text-[13px] font-bold text-ink flex items-center justify-center gap-2 shadow-xs"
            >
              <Download size={16} className="text-sky" />
              <span>Export</span>
            </button>

            <label className="py-3 px-3 bg-white hover:bg-cream-200/40 border border-cream-200 rounded-2xl text-[13px] font-bold text-ink flex items-center justify-center gap-2 cursor-pointer shadow-xs">
              <Upload size={16} className="text-coral" />
              <span>Import</span>
              <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
            </label>
          </div>

          {importStatus && (
            <div className="text-xs font-mono text-center p-2.5 rounded-xl bg-white border border-cream-200 text-ink">
              {importStatus}
            </div>
          )}

          {/* Cloudflare Workers AI Config */}
          <div className="bg-white p-3.5 rounded-2xl border border-cream-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <Key size={16} className="text-sun" />
                <span>Cloudflare AI</span>
              </div>
              <span className="text-[10px] font-mono text-ink-mute">
                {usageStats.todayCalls}/{usageStats.dailyCap} today
              </span>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={cfAccountId}
                onChange={(e) => setCfAccountId(e.target.value)}
                placeholder="Cloudflare Account ID"
                className="w-full bg-cream-100 border border-cream-200 rounded-xl px-3 py-2 text-xs text-ink font-mono focus:border-coral focus:outline-none"
              />
              <input
                type="password"
                value={cfApiToken}
                onChange={(e) => setCfApiToken(e.target.value)}
                placeholder="Cloudflare Workers AI API Token"
                className="w-full bg-cream-100 border border-cream-200 rounded-xl px-3 py-2 text-xs text-ink font-mono focus:border-coral focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={cfVisionModel}
                  onChange={(e) => setCfVisionModel(e.target.value)}
                  placeholder="Vision model"
                  className="bg-cream-100 border border-cream-200 rounded-xl px-2.5 py-1.5 text-[10px] text-ink font-mono focus:border-coral focus:outline-none"
                />
                <input
                  type="text"
                  value={cfTextModel}
                  onChange={(e) => setCfTextModel(e.target.value)}
                  placeholder="Text model"
                  className="bg-cream-100 border border-cream-200 rounded-xl px-2.5 py-1.5 text-[10px] text-ink font-mono focus:border-coral focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Llama 4 Scout 17B (Stronger)', id: '@cf/meta/llama-4-scout-17b-16e-instruct' },
                  { label: 'Llama 3.2 11B', id: '@cf/meta/llama-3.2-11b-vision-instruct' },
                ].map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setCfVisionModel(preset.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                      cfVisionModel.trim() === preset.id
                        ? 'bg-coral text-white border-coral'
                        : 'bg-cream-100 text-ink-mute border-cream-200 hover:text-ink'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <button
                onClick={handleSaveCloudflare}
                className="w-full py-2 bg-coral hover:bg-coral-hover text-white font-bold rounded-xl text-xs transition-colors flex items-center justify-center gap-1"
              >
                {savedSuccess ? <Check size={14} /> : null}
                <span>{savedSuccess ? 'Saved Cloudflare Config' : 'Save AI Config'}</span>
              </button>
              <button onClick={handleCheckModels} disabled={checkingModels}
                className="w-full py-2 border border-coral text-coral font-bold rounded-xl text-xs disabled:opacity-50">
                {checkingModels ? 'Checking text and photo models…' : 'Check Models (2 AI attempts)'}
              </button>
              <div role="status" className="text-[11px] text-ink-mute break-words space-y-1">
                {modelChecks.map((message, index) => <p key={index}>{message}</p>)}
              </div>
              <p className="text-[10px] text-ink-mute">This checks the connection and image support. Nutrition remains an estimate: check portion size, ingredients, and cooking oil.</p>
              <AiAllowance />
            </div>
          </div>

          {/* Daily AI Cross-Check & 1-Run Undo */}
          <div className="bg-white p-3.5 rounded-2xl border border-cream-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <RefreshCw size={15} className="text-coral" />
                <span>AI Cross-Check (4:30 AM IST)</span>
              </div>
              {auditState.lastRun?.runDate && (
                <span className="text-[10px] font-mono text-ink-mute">
                  Last: {auditState.lastRun.runDate}
                </span>
              )}
            </div>
            <p className="text-xs text-ink-mute leading-relaxed">
              {auditStatus ||
                auditState.lastRun?.summary ||
                'Audits yesterday’s meals once daily after 4:30 AM IST using remaining AI tokens and notifies you of any overrides.'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleRunAuditNow}
                disabled={auditRunning}
                className="py-2 px-3 bg-coral hover:bg-coral-hover text-white font-bold rounded-xl text-xs disabled:opacity-50"
              >
                {auditRunning ? 'Checking...' : 'Run Now'}
              </button>
              <button
                type="button"
                onClick={handleUndoAudit}
                disabled={!auditState.undoState?.entries.length}
                className="py-2 px-3 bg-cream-100 border border-cream-200 text-ink font-bold rounded-xl text-xs disabled:opacity-40"
              >
                Undo AI Override{auditState.undoState?.entries.length ? ` (${auditState.undoState.entries.length})` : ''}
              </button>
            </div>
          </div>

          {/* Local Notifications & Custom Reminders */}
          <div className="bg-white p-3.5 rounded-3xl border border-cream-200 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-coral-light text-coral flex items-center justify-center">
                  <Bell size={16} />
                </div>
                <div>
                  <span className="text-sm font-bold text-ink block leading-tight">
                    Local Notifications
                  </span>
                  <span className="text-[10px] font-mono text-ink-mute">
                    {notifStatus || `${notifRules.filter((r) => r.enabled).length} enabled`}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    const sent = triggerTestNotification();
                    setNotifStatus(sent
                      ? 'Request sent. If no result appears, fully restart Ayu and check that your APK includes notification support.'
                      : 'Notifications require the installed Android app.');
                  }}
                  className="px-2.5 py-1.5 bg-coral-light text-coral hover:bg-coral hover:text-white rounded-xl text-[11px] font-bold transition-colors"
                >
                  Test
                </button>
                <button
                  onClick={() => setShowAddNotif(!showAddNotif)}
                  className="px-2.5 py-1.5 bg-ink text-white rounded-xl text-[11px] font-bold flex items-center gap-1"
                >
                  <Plus size={12} />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {showAddNotif && (
              <div className="p-3 bg-cream-100 border border-cream-200 rounded-2xl space-y-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {['🔔', '💧', '🥗', '🏋️', '🌙', '⚖️', '💊'].map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setNewEmoji(em)}
                      className={`w-7 h-7 rounded-lg text-sm flex items-center justify-center border ${
                        newEmoji === em
                          ? 'bg-coral text-white border-coral'
                          : 'bg-white border-cream-200'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Reminder title"
                    className="flex-1 bg-white border border-cream-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-ink focus:border-coral focus:outline-none"
                  />
                  <input
                    type="time"
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="bg-white border border-cream-200 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-ink focus:border-coral focus:outline-none"
                  />
                </div>
                <input
                  type="text"
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  placeholder="Short message..."
                  className="w-full bg-white border border-cream-200 rounded-xl px-2.5 py-1.5 text-xs text-ink focus:border-coral focus:outline-none"
                />
                <button
                  onClick={handleAddNotif}
                  className="w-full py-2 bg-coral hover:bg-coral-hover text-white rounded-xl text-xs font-bold"
                >
                  Save Reminder
                </button>
              </div>
            )}

            <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
              {notifRules.map((rule) => {
                const timeStr = `${String(rule.hour).padStart(2, '0')}:${String(
                  rule.minute
                ).padStart(2, '0')}`;
                return (
                  <div
                    key={rule.id}
                    className={`p-2.5 rounded-2xl border flex items-center gap-2.5 transition-colors ${
                      rule.enabled
                        ? 'bg-cream-100 border-coral/25'
                        : 'bg-cream-50 border-cream-200 opacity-65'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => updateNotifRule(rule.id, { enabled: !rule.enabled })}
                      className={`w-9 h-5 rounded-full p-0.5 transition-colors flex-none ${
                        rule.enabled ? 'bg-coral' : 'bg-cream-300'
                      }`}
                      aria-label={`Toggle ${rule.title}`}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                          rule.enabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <div className="w-8 h-8 rounded-xl bg-white border border-cream-200 flex items-center justify-center text-sm flex-none">
                      {rule.emoji}
                    </div>
                    <div className="flex-1 min-w-0">
                      <b className="text-xs font-bold text-ink block truncate">{rule.title}</b>
                      <span className="text-[10px] text-ink-mute block truncate">{rule.body}</span>
                    </div>
                    <input
                      type="time"
                      value={timeStr}
                      onChange={(e) => {
                        const [h, m] = e.target.value.split(':');
                        updateNotifRule(rule.id, {
                          hour: parseInt(h || '0', 10) || 0,
                          minute: parseInt(m || '0', 10) || 0,
                        });
                      }}
                      className="bg-white border border-cream-200 rounded-xl px-2 py-1 text-[11px] font-mono font-bold text-ink focus:border-coral focus:outline-none"
                    />
                    {rule.isCustom && (
                      <button
                        onClick={() => handleDeleteNotif(rule.id)}
                        className="p-1.5 text-rose hover:bg-rose-light rounded-lg"
                        title="Delete custom reminder"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Google Health Connect Status & Sync */}
          <div className="bg-white p-3.5 rounded-3xl border border-cream-200 space-y-2 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity size={16} className="text-coral" />
                <div>
                  <span className="text-xs font-bold text-ink block">Google Health Connect</span>
                  <span className="text-[10px] font-mono text-ink-mute block">
                    {healthStatus || 'Tap Sync to read Steps, Sleep, Weight & HR'}
                  </span>
                </div>
              </div>
              <button
                onClick={handleTriggerHealthSync}
                className="px-3 py-1.5 bg-coral hover:bg-coral-hover text-white rounded-xl text-xs font-bold flex-none"
              >
                Sync
              </button>
            </div>
          </div>

          {/* Clear All Data */}
          <button
            onClick={handleResetDefaults}
            className="w-full py-3 bg-white hover:bg-rose-light border border-cream-200 hover:border-rose text-ink-mute hover:text-rose rounded-2xl text-[13px] font-bold flex items-center justify-center gap-2 transition-colors"
          >
            <RotateCcw size={16} />
            <span>Clear All Data</span>
          </button>
        </div>
      </div>
    </div>
  );
};
