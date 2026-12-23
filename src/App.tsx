import { ActivityToast } from './components/ActivityToast';
import React, { useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Sliders, Settings, Edit3 } from 'lucide-react';
import { HomeScreen } from './components/HomeScreen';
import { MealsScreen } from './components/MealsScreen';
import { TrainScreen } from './components/TrainScreen';
import { ProgressScreen } from './components/ProgressScreen';
import { BottomNavigation, TabType } from './components/BottomNavigation';
import { SnapMealModal } from './components/SnapMealModal';
import { TargetOverrideModal, getBaselineTargets } from './components/TargetOverrideModal';
import { WorkoutSessionModal } from './components/WorkoutSessionModal';
import { SettingsModal } from './components/SettingsModal';
import { EditBiometricsModal } from './components/EditBiometricsModal';
import { EditHubModal, EditHubSection } from './components/EditHubModal';
import { db, ensureWeeklySnapshotIfDue } from './db';
import { initializeDatabaseSeed } from './db/seed';
import { getTodayDateString, shiftDate } from './utils/date';
import { loadNotificationRules, syncNotificationsToNative } from './utils/notifications';
import { calculate7DayMovingAverage } from './utils/analytics';
import { subscribeMealQueue, triggerMealQueueSync } from './utils/mealQueue';
import { maybeRunDailyMealAudit } from './utils/mealAudit';
import {
  MealLog,
  WorkoutSession,
  WorkoutTemplate,
  DailyTargets,
  DailyBiometrics,
} from './types';

export const App: React.FC = () => {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const editable = () => {
      const element = document.activeElement;
      return element instanceof HTMLElement && (element.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="date"]):not([type="time"]):not([type="button"]), textarea') || element.isContentEditable);
    };
    const onFocus = () => setKeyboardOpen(editable());
    const onBlur = () => window.setTimeout(() => setKeyboardOpen(editable()), 0);
    const onKeyboard = (event: MessageEvent) => {
      try {
        const payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (payload?.type === 'AYU_KEYBOARD_VISIBILITY') setKeyboardOpen(Boolean(payload.visible));
      } catch { /* Unrelated bridge message. */ }
    };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onBlur);
    window.addEventListener('message', onKeyboard);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onBlur);
      window.removeEventListener('message', onKeyboard);
    };
  }, []);
  const [activeTab, setActiveTab] = useState<TabType>('home');
  const [currentDate, setCurrentDate] = useState<string>(getTodayDateString());
  const [targets, setTargets] = useState<DailyTargets>({
    date: currentDate,
    target_calories: 2200,
    target_protein_g: 160,
    target_carbs_g: 220,
    target_fat_g: 70,
    target_water_ml: 3000,
    is_override: false,
  });
  const [mealLogs, setMealLogs] = useState<MealLog[]>([]);
  const [workoutSessions, setWorkoutSessions] = useState<WorkoutSession[]>([]);
  const [workoutTemplates, setWorkoutTemplates] = useState<WorkoutTemplate[]>([]);
  const [biometrics, setBiometrics] = useState<DailyBiometrics | undefined>(undefined);
  const [historicalWeights, setHistoricalWeights] = useState<
    { date: string; weight: number; moving_avg: number }[]
  >([]);

  // Modals state
  const [isQuickSnapOpen, setIsQuickSnapOpen] = useState(false);
  const [isTargetModalOpen, setIsTargetModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isEditBioOpen, setIsEditBioOpen] = useState(false);
  const [editHubSection, setEditHubSection] = useState<EditHubSection | null>(null);
  const [activeWorkoutTemplate, setActiveWorkoutTemplate] = useState<WorkoutTemplate | undefined>(
    undefined
  );
  const [isWorkoutModalOpen, setIsWorkoutModalOpen] = useState(false);
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [isQueueProcessing, setIsQueueProcessing] = useState(false);

  const loadDashboardData = useCallback(async () => {
    const targetRec = await db.daily_targets.get(currentDate);
    if (targetRec) {
      setTargets(targetRec);
    } else {
      const baseline = getBaselineTargets();
      setTargets({
        date: currentDate,
        ...baseline,
        is_override: false,
      });
    }

    const meals = await db.meal_logs.where('date').equals(currentDate).toArray();
    setMealLogs(meals);

    const workouts = await db.workout_sessions.where('date').equals(currentDate).toArray();
    setWorkoutSessions(workouts);

    const tmpls = await db.workout_templates.toArray();
    setWorkoutTemplates(tmpls);

    const bio = await db.daily_biometrics.get(currentDate);
    setBiometrics(bio);

    const allBio = await db.daily_biometrics.toArray();
    const weightRecords = allBio
      .filter((b) => b.weight_kg !== undefined)
      .map((b) => ({ date: b.date, weight: b.weight_kg! }));

    const computed = calculate7DayMovingAverage(weightRecords);
    setHistoricalWeights(computed);
  }, [currentDate]);

  useEffect(() => {
    async function init() {
      await initializeDatabaseSeed();
      await ensureWeeklySnapshotIfDue();
      await loadDashboardData();
      syncNotificationsToNative(loadNotificationRules());
      const count = await db.pending_meal_syncs.count();
      setPendingQueueCount(count);
      if (count > 0) {
        triggerMealQueueSync();
      }
    }
    init();
  }, [loadDashboardData]);

  // Global background AI meal queue listener + lifecycle triggers
  useEffect(() => {
    const unsubscribe = subscribeMealQueue(({ items, isDraining, completedCount }) => {
      setPendingQueueCount(items.length);
      setIsQueueProcessing(
        isDraining && items.some((it) => it.status === 'processing' || it.status === 'queued')
      );
      if (completedCount > 0) {
        void loadDashboardData();
      }
    });

    const triggerAudit = () => {
      void maybeRunDailyMealAudit().then((res) => {
        if (res && res.updatedCount > 0) {
          void loadDashboardData();
        }
      });
    };

    triggerAudit();
    const onOnline = () => triggerMealQueueSync();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerMealQueueSync();
        triggerAudit();
      }
    };

    const queueHeartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible') triggerMealQueueSync();
    }, 30_000);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unsubscribe();
      window.clearInterval(queueHeartbeat);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadDashboardData]);

  // Listen for live Android native pedometer & Google Health Connect updates
  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      try {
        const parsed = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (parsed?.type === 'AYU_PHONE_STEPS_DELTA' && parsed.delta > 0) {
          const todayKey = getTodayDateString();
          const existing = await db.daily_biometrics.get(todayKey);
          if (existing?.steps_is_manual) return;
          await db.daily_biometrics.put({
            ...existing,
            date: todayKey,
            steps: (existing?.steps || 0) + parsed.delta,
            water_ml: existing?.water_ml ?? 0,
            weight_is_manual: existing?.weight_is_manual ?? false,
            sleep_is_manual: existing?.sleep_is_manual ?? false,
            steps_is_manual: false,
            updated_at: new Date().toISOString(),
          });
          await loadDashboardData();
        } else if (parsed?.type === 'AYU_APP_ACTIVE') {
          triggerMealQueueSync();
          void maybeRunDailyMealAudit().then((res) => {
            if (res && res.updatedCount > 0) void loadDashboardData();
          });
        } else if (parsed?.type === 'AYU_HEALTH_CONNECT_SYNC' && parsed.data) {
          const todayKey = getTodayDateString();
          const existing = await db.daily_biometrics.get(todayKey);
          const payload = parsed.data as {
            steps?: number;
            sleep_hours?: number;
            weight_kg?: number;
            resting_hr?: number;
          };

          await db.daily_biometrics.put({
            ...existing,
            date: todayKey,
            steps:
              existing?.steps_is_manual
                ? existing.steps
                : typeof payload.steps === 'number'
                  ? Math.max(existing?.steps || 0, payload.steps)
                  : existing?.steps,
            sleep_hours:
              existing?.sleep_is_manual
                ? existing.sleep_hours
                : typeof payload.sleep_hours === 'number'
                  ? payload.sleep_hours
                  : existing?.sleep_hours,
            weight_kg:
              existing?.weight_is_manual
                ? existing.weight_kg
                : typeof payload.weight_kg === 'number'
                  ? payload.weight_kg
                  : existing?.weight_kg,
            resting_hr:
              typeof payload.resting_hr === 'number'
                ? payload.resting_hr
                : existing?.resting_hr,
            water_ml: existing?.water_ml ?? 0,
            weight_is_manual: existing?.weight_is_manual ?? false,
            sleep_is_manual: existing?.sleep_is_manual ?? false,
            steps_is_manual: existing?.steps_is_manual ?? false,
            updated_at: new Date().toISOString(),
          });
          await loadDashboardData();
        }
      } catch {
        // Ignore unrelated window messages
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [loadDashboardData]);

  const handleOpenSessionModal = (template?: WorkoutTemplate) => {
    setActiveWorkoutTemplate(template);
    setIsWorkoutModalOpen(true);
  };

  const today = getTodayDateString();
  const isToday = currentDate === today;

  return (
    <div className="min-h-[100dvh] bg-[#F0EBE1] text-ink flex flex-col items-center sm:justify-center sm:py-6">
      <ActivityToast />
      {/* Mobile Frame Container (100dvh locked on mobile so top/bottom bars never move) */}
      <div className="w-full max-w-[430px] h-[100dvh] sm:max-w-[390px] sm:h-[844px] bg-cream-100 sm:border-[8px] sm:border-ink sm:rounded-[44px] shadow-2xl flex flex-col overflow-hidden relative">
        {/* Fixed Top Utility Bar */}
        <header className="shrink-0 z-30 px-4 py-2.5 bg-cream-100/95 backdrop-blur-md border-b border-cream-200/70 flex items-center justify-between">
          <div className="flex items-center bg-white border border-cream-200 rounded-full px-1.5 py-1 shadow-xs">
            <button
              onClick={() => setCurrentDate(shiftDate(currentDate, -1))}
              className="p-1 text-ink-mute hover:text-ink"
              title="Previous Day"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              onClick={() => setCurrentDate(today)}
              className="text-[13px] font-semibold text-ink px-2"
            >
              {isToday ? 'Today' : currentDate.slice(5)}
            </button>
            <button
              onClick={() => setCurrentDate(shiftDate(currentDate, 1))}
              className="p-1 text-ink-mute hover:text-ink"
              title="Next Day"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                setEditHubSection(
                  activeTab === 'train' ? 'train' : activeTab === 'meals' ? 'meals' : 'vitals'
                )
              }
              className="p-2.5 rounded-full bg-white border border-cream-200 text-ink-mute hover:text-coral shadow-xs transition-colors"
              title="Edit All (Meals, Train, Vitals)"
            >
              <Edit3 size={16} />
            </button>
            <button
              onClick={() => setIsTargetModalOpen(true)}
              className="p-2.5 rounded-full bg-white border border-cream-200 text-ink-mute hover:text-coral shadow-xs transition-colors"
              title="Daily Targets"
            >
              <Sliders size={16} />
            </button>
            <button
              onClick={() => setIsSettingsModalOpen(true)}
              className="w-9 h-9 rounded-full bg-coral text-white flex items-center justify-center shadow-xs hover:opacity-90"
              title="Settings & Backup"
              aria-label="Settings"
            >
              <Settings size={17} />
            </button>
          </div>
        </header>

        {/* Scrollable Screen Content */}
        <main className="flex-1 overflow-y-auto px-4 pt-3 pb-3 scrollbar-none">
          {pendingQueueCount > 0 && (
            <button
              onClick={() => setActiveTab('meals')}
              className="w-full mb-3 px-3 py-2 rounded-2xl bg-sun-light/85 border border-sun/40 flex items-center justify-between text-xs text-ink"
            >
              <span className="font-bold">
                {isQueueProcessing
                  ? `Analyzing ${pendingQueueCount} queued meal${pendingQueueCount > 1 ? 's' : ''} in background...`
                  : `${pendingQueueCount} meal${pendingQueueCount > 1 ? 's' : ''} saved in local AI queue`}
              </span>
              <span className="text-[11px] font-bold text-coral">View</span>
            </button>
          )}
          {activeTab === 'home' && (
            <HomeScreen
              currentDate={currentDate}
              targets={targets}
              mealLogs={mealLogs}
              biometrics={biometrics}
              historicalWeights={historicalWeights}
              onOpenEditBiometrics={() => setIsEditBioOpen(true)}
              onNavigateMeals={() => setActiveTab('meals')}
              onOpenQuickSnap={() => setIsQuickSnapOpen(true)}
              onNavigateProgress={() => setActiveTab('progress')}
              onRefresh={loadDashboardData}
            />
          )}

          {activeTab === 'meals' && (
            <MealsScreen
              currentDate={currentDate}
              targets={targets}
              mealLogs={mealLogs}
              onOpenQuickSnap={() => setIsQuickSnapOpen(true)}
              onRefresh={loadDashboardData}
            />
          )}

          {activeTab === 'train' && (
            <TrainScreen
              currentDate={currentDate}
              sessions={workoutSessions}
              templates={workoutTemplates}
              onOpenSessionModal={handleOpenSessionModal}
              onRefresh={loadDashboardData}
            />
          )}

          {activeTab === 'progress' && (
            <ProgressScreen
              currentDate={currentDate}
              biometrics={biometrics}
              historicalWeights={historicalWeights}
            />
          )}
        </main>

        {/* Bottom Navigation */}
        {!keyboardOpen && <BottomNavigation
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onOpenQuickSnap={() => setIsQuickSnapOpen(true)}
          pendingQueueCount={pendingQueueCount}
        />}

        {/* Modals & Sheets */}
        {isQuickSnapOpen && (
          <SnapMealModal
            currentDate={currentDate}
            onClose={() => setIsQuickSnapOpen(false)}
            onRefresh={loadDashboardData}
          />
        )}

        {isTargetModalOpen && (
          <TargetOverrideModal
            currentDate={currentDate}
            targets={targets}
            onClose={() => setIsTargetModalOpen(false)}
            onRefresh={loadDashboardData}
          />
        )}

        {isWorkoutModalOpen && (
          <WorkoutSessionModal
            currentDate={currentDate}
            template={activeWorkoutTemplate}
            onClose={() => setIsWorkoutModalOpen(false)}
            onRefresh={loadDashboardData}
          />
        )}

        {isSettingsModalOpen && (
          <SettingsModal
            onClose={() => setIsSettingsModalOpen(false)}
            onRefresh={loadDashboardData}
          />
        )}

        {isEditBioOpen && (
          <EditBiometricsModal
            currentDate={currentDate}
            biometrics={biometrics}
            onClose={() => setIsEditBioOpen(false)}
            onRefresh={loadDashboardData}
          />
        )}

        {editHubSection && (
          <EditHubModal
            initialSection={editHubSection}
            currentDate={currentDate}
            targets={targets}
            mealLogs={mealLogs}
            workoutSessions={workoutSessions}
            workoutTemplates={workoutTemplates}
            biometrics={biometrics}
            onClose={() => setEditHubSection(null)}
            onRefresh={loadDashboardData}
          />
        )}
      </div>
    </div>
  );
};

export default App;
