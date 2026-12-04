import { Icon } from '../../components/ui/Icon';
import React, { useRef, useState } from 'react';
import './Settings.css';
import { SettingsSection } from './components/SettingsSection';
import { SettingsItem } from './components/SettingsItem';
import { useAppContext, STORAGE_KEYS } from '../../context/AppContext';
import { useTaskContext } from '../../context/TaskContext';
import { useHabitContext } from '../../context/HabitContext';
import { useNoteContext } from '../../context/NoteContext';
import { useSettingsContext } from '../../context/SettingsContext';
import type { AppSettings } from '../../types';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/ui/Modal';
import { privacyPolicy, termsOfService, openSourceLicenses } from '../../data/legalContent';
import packageJson from '../../../package.json';
import { DEFAULT_AVATAR } from '../../components/layout/assets';
import { writeLocalState } from '../../services/db';
import { pushCloudValue } from '../../services/cloudSync';

// Reset mengosongkan semua domain data. Settings sengaja dipertahankan karena berisi
// preferensi tema dan API key milik pengguna.
const EMPTY_STATE: Record<string, unknown> = {
  [STORAGE_KEYS.APP_DATA]: [{ name: 'Inbox', tasks: [] }],
  [STORAGE_KEYS.XP]: 0,
  [STORAGE_KEYS.HABITS]: [],
  [STORAGE_KEYS.HABIT_HISTORY]: {},
  [STORAGE_KEYS.STREAK_DATA]: [],
  [STORAGE_KEYS.HISTORY_DATA]: {},
  [STORAGE_KEYS.NOTES]: [],
};

const BACKUP_KEYS = ['appData', 'xp', 'habits', 'historyData', 'habitHistory', 'streakData', 'notes'];

export const Settings: React.FC = () => {
  const { isAppLoading, xp, historyData } = useAppContext();
  const { appData } = useTaskContext();
  const { habits, habitHistory, streakData } = useHabitContext();
  const { notes } = useNoteContext();
  const { settings, setSettings } = useSettingsContext();
  const { showToast } = useToast();
  const { user, loginWithGoogle, logout } = useAuth();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isLegalModalOpen, setLegalModalOpen] = useState(false);
  const [modalContent, setModalContent] = useState<React.ReactNode>(null);
  const [modalTitle, setModalTitle] = useState('');

  const showLegalModal = (title: string, content: React.ReactNode) => {
    setModalTitle(title);
    setModalContent(content);
    setLegalModalOpen(true);
  };

  const showPrivacyPolicy = () => {
    showLegalModal('Privacy Policy', privacyPolicy);
  };

  const showTermsOfService = () => {
    showLegalModal('Terms of Service', termsOfService);
  };

  const showOpenSourceLicenses = () => {
    const licenses = openSourceLicenses(packageJson.dependencies, packageJson.devDependencies);
    showLegalModal('Open Source Licenses', licenses);
  };


  // Basic mock stats for now
  const allTasks = appData ? appData.flatMap(cat => cat.tasks) : [];
  const totalTasks = allTasks.length;
  const completedTasks = allTasks.filter(t => t.done).length;
  const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  // Import dan Reset mengubah state di luar hook, jadi nilainya ditulis ke IndexedDB lengkap
  // dengan stempel waktu sekarang, lalu didorong ke cloud. Tanpa itu, reload berikutnya akan
  // memulihkan data lama dari cloud dan hasil import/reset seolah hilang.
  const applyStateSnapshot = async (values: Record<string, unknown>) => {
    const now = Date.now();
    await Promise.all(Object.entries(values).map(async ([key, value]) => {
      await writeLocalState(key, value, now);
      if (user) await pushCloudValue(user.uid, key, value, now);
    }));
  };

  const handleExport = () => {
    const exportPayload = {
      appData,
      xp,
      habits,
      historyData,
      habitHistory,
      streakData,
      notes
    };

    const dataString = JSON.stringify(exportPayload, null, 2);
    const blob = new Blob([dataString], { type: "application/json" });
    const a = document.createElement("a");
    
    a.href = URL.createObjectURL(blob);
    a.download = `lifeflow-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    
    URL.revokeObjectURL(a.href);
    showToast("Data exported successfully!", 'success');
  };

  const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const imported = JSON.parse(e.target?.result as string);
        // Tolak file yang bukan backup LifeFlow supaya tidak mengosongkan data pengguna.
        if (!imported || typeof imported !== 'object' || !BACKUP_KEYS.some(k => k in imported)) {
          throw new Error('File bukan backup LifeFlow');
        }

        await applyStateSnapshot({
          [STORAGE_KEYS.APP_DATA]: imported.appData || [],
          [STORAGE_KEYS.XP]: Number(imported.xp) || 0,
          [STORAGE_KEYS.HABITS]: imported.habits || [],
          [STORAGE_KEYS.HISTORY_DATA]: imported.historyData || {},
          [STORAGE_KEYS.HABIT_HISTORY]: imported.habitHistory || {},
          [STORAGE_KEYS.STREAK_DATA]: imported.streakData || [],
          [STORAGE_KEYS.NOTES]: imported.notes || [],
        });

        showToast("Data restored successfully! Reloading...", 'success');
        
        setTimeout(() => window.location.reload(), 1000);
      } catch (err) {
        console.error("Import error:", err);
        showToast("Corrupted or invalid file.", 'error');
      }
    };

    event.target.value = "";
    reader.readAsText(file);
  };

  const handleResetData = () => {
    setConfirmOpen(true);
  };

  const handleConfirmReset = async () => {
    await applyStateSnapshot(EMPTY_STATE);
    window.location.reload();
  };

  const handleThemeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSettings((prev: AppSettings) => ({ ...prev, theme: e.target.value }));
  };

  if (isAppLoading) {
    return (
      <div className="settings-wrapper">
        <div className="skeleton skeleton-title settings-skeleton-title" />
        <div className="skeleton settings-skeleton-card" />
        <div className="skeleton settings-skeleton-card settings-skeleton-card--short" />
      </div>
    );
  }

  return (
    <div className="settings-wrapper">
      <div className="dashboard-header settings-header">
        <div>
          <h1 className="settings-title"><Icon name="settings" size={26} /> Settings</h1>
          <p className="settings-subtitle">Manage your preferences, account, and data</p>
        </div>
      </div>

      <div className="settings-grid">
        {/* 1. Account */}
        <SettingsSection title="Account" icon={<Icon name="user" />}>
          <div className="settings-profile">
            <img
              src={user?.photoURL || DEFAULT_AVATAR}
              alt="Profile"
            />
            <div className="settings-profile-info">
              <h4>
                {user ? (user.displayName || 'LifeFlow User') : 'Guest User'}
              </h4>
              <p>
                {user ? user.email : 'Local Data Only'}
              </p>
              {user && (
                <span className="settings-signed-in">● Signed In</span>
              )}
            </div>
          </div>
          <SettingsItem title="">
            {!user ? (
              <button id="settingsLoginBtn" className="settings-btn settings-btn--block outline" onClick={loginWithGoogle}>
                Sign In with Google
              </button>
            ) : (
              <button id="settingsLogoutBtn" className="settings-btn settings-btn--block outline" onClick={logout}>
                Sign Out
              </button>
            )}
          </SettingsItem>
        </SettingsSection>

        {/* 2. Appearance */}
        <SettingsSection title="Appearance" icon={<Icon name="palette" />}>
          <SettingsItem title="Theme" description="Select your app theme" rightElement={
            <select className="settings-select" value={settings?.theme || 'system'} onChange={handleThemeChange}>
              <option value="system">System Default</option>
              <option value="dark">Dark Mode</option>
              <option value="light">Light Mode</option>
            </select>
          } />
        </SettingsSection>

        {/* 3. Notifications */}
        <SettingsSection title="Notifications" icon={<Icon name="bell" />}>
          <SettingsItem title="Habit Reminders" description="Get notified for incomplete habits" rightElement={
            <label className="toggle-switch">
              <input type="checkbox" defaultChecked />
              <span className="slider"></span>
            </label>
          } />
          <SettingsItem title="Task Reminders" description="Get notified for upcoming tasks" rightElement={
            <label className="toggle-switch">
              <input type="checkbox" defaultChecked />
              <span className="slider"></span>
            </label>
          } />
          <SettingsItem title="Daily Summary" description="Morning overview of your day" rightElement={
            <label className="toggle-switch">
              <input type="checkbox" defaultChecked />
              <span className="slider"></span>
            </label>
          } />
          <SettingsItem title="Sound Notification" description="Play sound on completion" rightElement={
            <label className="toggle-switch">
              <input type="checkbox" defaultChecked />
              <span className="slider"></span>
            </label>
          } />
        </SettingsSection>

        {/* 4. Productivity */}
        <SettingsSection title="Productivity" icon={<Icon name="zap" />}>
          <SettingsItem title="Start of Week" description="First day of the calendar" rightElement={
            <select className="settings-select" defaultValue="monday">
              <option value="monday">Monday</option>
              <option value="sunday">Sunday</option>
            </select>
          } />
          <SettingsItem title="Default Task Priority" description="When creating new tasks" rightElement={
            <select className="settings-select" defaultValue="medium">
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          } />
          <SettingsItem title="Default Calendar View" description="Initial view for calendar" rightElement={
            <select className="settings-select" defaultValue="month">
              <option value="month">Month</option>
              <option value="week">Week</option>
              <option value="day">Day</option>
            </select>
          } />
          <SettingsItem title="Habit Goal Display" description="How to show progress" rightElement={
            <select className="settings-select" defaultValue="percentage">
              <option value="percentage">Percentage</option>
              <option value="count">Count (e.g., 2/5)</option>
            </select>
          } />
        </SettingsSection>

        {/* 5. AI Workspace */}
        <SettingsSection title="AI Workspace" icon={<Icon name="spark" />}>
          <SettingsItem
            title="Gemini API Key"
            description="Optional: enhanced semantic extraction with Google Gemini (leave empty for smart local-first extractor). 🔒 Stored locally on this device only; never synced to cloud."
            rightElement={
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input
                  type="password"
                  className="form-input settings-input-inline"
                  placeholder="AIzaSy... (optional)"
                  value={(settings?.geminiApiKey as string) || ''}
                  onChange={(e) => setSettings(prev => ({ ...prev, geminiApiKey: e.target.value }))}
                />
                {settings?.geminiApiKey ? (
                  <button
                    type="button"
                    className="settings-btn outline"
                    style={{ color: 'var(--color-danger, #ef4444)', borderColor: 'var(--color-danger, #ef4444)' }}
                    onClick={() => setSettings(prev => ({ ...prev, geminiApiKey: '' }))}
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            }
          />
        </SettingsSection>

        {/* 6. Data Management */}
        <SettingsSection title="Data Management" icon={<Icon name="database" />}>
          <SettingsItem
            title="Sync Status"
            description={user ? `Auto-sync active for ${user.email}` : 'Sign in to sync across devices'}
            rightElement={<span className="settings-stat-label">{user ? 'Synced' : 'Off'}</span>}
          />
          <SettingsItem title="Backup Data" description="Download a backup JSON" rightElement={
            <button className="settings-btn outline" onClick={handleExport}>Export</button>
          } />
          <SettingsItem title="Restore Data" description="Restore from JSON backup" rightElement={
            <>
              <button className="settings-btn outline" onClick={() => fileInputRef.current?.click()}>Import</button>
              <input type="file" ref={fileInputRef} accept=".json" hidden onChange={handleImport} />
            </>
          } />
        </SettingsSection>

        {/* 6. Statistics Summary */}
        <SettingsSection title="Your Statistics" icon={<Icon name="chart" />}>
          <div className="settings-stats">
            <div>
              <span className="settings-stat-label">Total Tasks</span>
              <div className="settings-stat-value">{totalTasks}</div>
            </div>
            <div>
              <span className="settings-stat-label">Completion Rate</span>
              <div className="settings-stat-value">{completionRate}%</div>
            </div>
          </div>
        </SettingsSection>

        {/* Legal & Information */}
        <SettingsSection title="Legal & Information" icon={<Icon name="file" />}>
          <SettingsItem title="Privacy Policy" description="Privacy policy and user data protection." rightElement={
            <button className="settings-btn outline" onClick={showPrivacyPolicy}>View</button>
          } />
          <SettingsItem title="Terms of Service" description="Terms and conditions for using LifeFlow." rightElement={
            <button className="settings-btn outline" onClick={showTermsOfService}>View</button>
          } />
          <SettingsItem title="Open Source Licenses" description="Licenses for third-party libraries used." rightElement={
            <button className="settings-btn outline" onClick={showOpenSourceLicenses}>View</button>
          } />
        </SettingsSection>

        {/* App Installation */}
        <SettingsSection title="App Installation" icon={<Icon name="smartphone" />}>
          <SettingsItem title="PWA Application" description="Install LifeFlow on your device for offline access." rightElement={
            <button className="settings-btn outline">Install App</button>
          } />
        </SettingsSection>

        {/* Danger Zone */}
        <SettingsSection title="Danger Zone" icon={<Icon name="warning" />} className="settings-section--danger">
          <SettingsItem title="Reset Data" description="Delete tasks, habits, and notes for this account on every synced device, then restore defaults." rightElement={
            <button className="settings-btn solid-danger" onClick={handleResetData}>Reset Application Data</button>
          } />
        </SettingsSection>

      </div>

      {/* Reset Data Confirmation Modal */}
      {confirmOpen && (
        <div className="modal show">
          <div className="modal-content settings-confirm-modal">
            <h3>Reset Application Data</h3>
            <p className="settings-confirm-text">Are you sure you want to permanently delete all your tasks, habits, and notes? This also deletes them on every other device signed in to this account, and cannot be undone. Your theme and API key are kept.</p>
            <div className="settings-confirm-actions">
              <button className="btn btn-danger" onClick={handleConfirmReset}>Reset Data</button>
              <button className="btn btn-secondary" onClick={() => setConfirmOpen(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      <Modal isOpen={isLegalModalOpen} onClose={() => setLegalModalOpen(false)} title={modalTitle}>
        {modalContent}
      </Modal>
    </div>
  );
};
