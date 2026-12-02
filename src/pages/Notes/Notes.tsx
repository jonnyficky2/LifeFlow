import { Icon } from '../../components/ui/Icon';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppContext } from '../../context/AppContext';
import { useNoteContext } from '../../context/NoteContext';
import { useTaskContext } from '../../context/TaskContext';
import { useSettingsContext } from '../../context/SettingsContext';
import { useNotes } from '../../hooks/useNotes';
import { useTasks } from '../../hooks/useTasks';
import { useHabits } from '../../hooks/useHabits';
import { useToast } from '../../context/ToastContext';
import { Skeleton } from '../../components/ui/Skeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { extractTasks, extractHabits, type ExtractedTask, type ExtractedHabit } from '../../utils/aiExtractor';
import { noteDisplayTitle } from '../../utils/noteTitle';
import type { Note } from '../../types';
import './Notes.css';

type EditorSnapshot = {
  title: string;
  content: string;
  deadline: string;
  time: string;
  reminder: string;
};

const sameSnapshot = (a: EditorSnapshot, b: EditorSnapshot) =>
  a.title === b.title && a.content === b.content && a.deadline === b.deadline &&
  a.time === b.time && a.reminder === b.reminder;

export const Notes: React.FC = () => {
  const { isAppLoading } = useAppContext();
  const { notes, setNotes, activeNoteId, setActiveNoteId, pendingNoteEdit, setPendingNoteEdit, saveNoteSnapshot } = useNoteContext();
  const { appData } = useTaskContext();
  const { settings } = useSettingsContext();
  const { updateNote, deleteNote } = useNotes();
  const { batchAddTasks } = useTasks();
  const { addHabits } = useHabits();
  const { showToast } = useToast();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved'>('saved');
  // Draft: catatan baru yang belum disimpan sampai user mengetik sesuatu.
  const [draftNoteId, setDraftNoteId] = useState<string | null>(null);

  useEffect(() => {
    if (!activeNoteId && notes.length > 0) {
      setActiveNoteId((notes.find(n => !n.hidden) ?? notes[0]).id);
    }
  }, [activeNoteId, notes, setActiveNoteId]);

  // Dibuka dari tombol "+" di Dashboard: langsung tampilkan editor.
  useEffect(() => {
    if (!pendingNoteEdit) return;
    setIsEditorOpen(true);
    setPendingNoteEdit(false);
  }, [pendingNoteEdit, setPendingNoteEdit]);

  // Local state for the editor to avoid laggy keystrokes
  const [localTitle, setLocalTitle] = useState('');
  const [localContent, setLocalContent] = useState('');
  const [localDeadline, setLocalDeadline] = useState('');
  const [localTime, setLocalTime] = useState('');
  const [localReminder, setLocalReminder] = useState('none');

  const pendingSaveRef = useRef<{ noteId: string; payload: Partial<Note> } | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const longPressFired = useRef(false);
  const historyRef = useRef<EditorSnapshot[]>([]);
  const historyIndexRef = useRef(-1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // AI Task Extraction states
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractModalOpen, setExtractModalOpen] = useState(false);
  const [extractedTasks, setExtractedTasks] = useState<ExtractedTask[]>([]);
  const [extractionEngine, setExtractionEngine] = useState<'local' | 'gemini'>('local');
  const [targetCatIndex, setTargetCatIndex] = useState(0);

  // AI Habit Extraction states
  const [isHabitExtracting, setIsHabitExtracting] = useState(false);
  const [habitExtractOpen, setHabitExtractOpen] = useState(false);
  const [extractedHabits, setExtractedHabits] = useState<ExtractedHabit[]>([]);
  const [habitExtractionEngine, setHabitExtractionEngine] = useState<'local' | 'gemini'>('local');

  const isDraft = draftNoteId !== null && draftNoteId === activeNoteId;
  const activeNoteData = useMemo(() => {
    if (isDraft) {
      return { id: activeNoteId as string, title: '', content: '', createdAt: '', updatedAt: '', deadline: '' } as Note;
    }
    return notes.find(n => n.id === activeNoteId) || null;
  }, [notes, activeNoteId, isDraft]);

  const getTodayDate = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const snapshotFromNote = (note: Note): EditorSnapshot => ({
    title: note.title === 'Untitled Note' ? '' : note.title,
    content: note.content,
    deadline: note.deadline || getTodayDate(),
    time: note.time || '',
    reminder: note.reminder || 'none'
  });

  // Simpan paksa ketikan yang masih menunggu debounce (pindah catatan / tab ditutup).
  const flushPendingSave = useCallback(() => {
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    updateNote(pending.noteId, pending.payload);
    setSaveStatus('saved');
  }, [updateNote]);

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
  }, []);

  const resetHistory = useCallback((snap: EditorSnapshot) => {
    historyRef.current = [snap];
    historyIndexRef.current = 0;
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const pushHistory = useCallback((snap: EditorSnapshot) => {
    const history = historyRef.current.slice(0, historyIndexRef.current + 1);
    const last = history[history.length - 1];
    if (last && sameSnapshot(last, snap)) {
      syncHistoryFlags();
      return;
    }
    history.push(snap);
    if (history.length > 50) history.shift();
    historyRef.current = history;
    historyIndexRef.current = history.length - 1;
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const applyHistorySnapshot = useCallback((snap: EditorSnapshot) => {
    setLocalTitle(snap.title);
    setLocalContent(snap.content);
    setLocalDeadline(snap.deadline);
    setLocalTime(snap.time);
    setLocalReminder(snap.reminder);
  }, []);

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    applyHistorySnapshot(historyRef.current[historyIndexRef.current]);
    syncHistoryFlags();
  }, [applyHistorySnapshot, syncHistoryFlags]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    applyHistorySnapshot(historyRef.current[historyIndexRef.current]);
    syncHistoryFlags();
  }, [applyHistorySnapshot, syncHistoryFlags]);

  // Sync local state when changing selected note
  useEffect(() => {
    if (activeNoteData) {
      // 'Untitled Note' dari catatan lama dianggap belum berjudul agar placeholder 2 kata pertama tampil.
      setLocalTitle(activeNoteData.title === 'Untitled Note' ? '' : activeNoteData.title);
      setLocalContent(activeNoteData.content);
      setLocalDeadline(activeNoteData.deadline || getTodayDate());
      setLocalTime(activeNoteData.time || '');
      setLocalReminder(activeNoteData.reminder || 'none');
      resetHistory(snapshotFromNote(activeNoteData));
    } else {
      setLocalTitle('');
      setLocalContent('');
      setLocalDeadline('');
      setLocalTime('');
      setLocalReminder('none');
      resetHistory({ title: '', content: '', deadline: '', time: '', reminder: 'none' });
    }
    return () => flushPendingSave();
    // We purposefully only run this when activeNoteId changes to populate the form.
    // We DO NOT run this when notes change, otherwise the debounce would overwrite keystrokes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNoteId]);

  // Jangan kehilangan ketikan terakhir saat tab disembunyikan atau ditutup.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushPendingSave();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flushPendingSave();
    };
  }, [flushPendingSave]);

  // Draft baru disimpan hanya setelah user mengetik judul atau isi.
  useEffect(() => {
    if (!isDraft || !activeNoteId) return;
    if (!localTitle.trim() && !localContent.trim()) return;
    const now = new Date().toISOString();
    const snapshot: EditorSnapshot = {
      title: localTitle,
      content: localContent,
      deadline: localDeadline || getTodayDate(),
      time: localTime,
      reminder: localReminder
    };
    setNotes(prev => [{
      id: activeNoteId,
      createdAt: now,
      updatedAt: now,
      ...snapshot
    }, ...prev]);
    setDraftNoteId(null);
    pushHistory(snapshot);
    setSaveStatus('saved');
  }, [isDraft, activeNoteId, localTitle, localContent, localDeadline, localTime, localReminder, setNotes, pushHistory]);

  // Debounced auto-save
  useEffect(() => {
    if (!activeNoteId || isDraft) return;

    // Check if there is actually a change to save
    if (activeNoteData && (
      activeNoteData.title !== localTitle || 
      activeNoteData.content !== localContent ||
      (activeNoteData.deadline || '') !== localDeadline ||
      (activeNoteData.time || '') !== localTime ||
      (activeNoteData.reminder || 'none') !== localReminder
    )) {
      const snapshot: EditorSnapshot = {
        title: localTitle,
        content: localContent,
        deadline: localDeadline || getTodayDate(),
        time: localTime,
        reminder: localReminder
      };
      pendingSaveRef.current = { noteId: activeNoteId, payload: snapshot };
      setSaveStatus('saving');

      const handler = setTimeout(() => {
        pendingSaveRef.current = null;
        updateNote(activeNoteId, snapshot);
        pushHistory(snapshot);
        setSaveStatus('saved');
      }, 500);

      return () => {
        clearTimeout(handler);
        // Timer batal karena ada render lebih baru: payload lama jangan ikut ter-flush
        // ke catatan yang sedang dibuka (mis. saat pindah catatan / buat draft).
        pendingSaveRef.current = null;
      };
    }
  }, [localTitle, localContent, localDeadline, localTime, localReminder, activeNoteId, isDraft, updateNote, activeNoteData, pushHistory]);

  const hiddenCount = notes.filter(n => n.hidden).length;
  const filteredNotes = notes.filter(n => (showHidden ? !!n.hidden : !n.hidden));

  const getNoteDateGroup = (isoString: string): string => {
    const date = new Date(isoString);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return 'Today';
    } else if (date.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    } else {
      return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
    }
  };

  const groupedNotes = useMemo(() => {
    const groups: { [key: string]: typeof notes } = {};
    
    // Sort notes by updatedAt desc
    const sorted = [...filteredNotes].sort((a, b) => 
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );

    sorted.forEach(note => {
      const key = note.isPinned ? 'Pinned' : getNoteDateGroup(note.updatedAt);
      if (!groups[key]) {
        groups[key] = [];
      }
      groups[key].push(note);
    });

    const result = Object.entries(groups).map(([title, notesList]) => ({
      title,
      notesList
    }));

    const pinnedIndex = result.findIndex(g => g.title === 'Pinned');
    if (pinnedIndex > -1) {
      const pinnedGroup = result.splice(pinnedIndex, 1)[0];
      result.unshift(pinnedGroup);
    }

    return result;
  }, [filteredNotes]);

  const handleCreateNote = () => {
    setShowHidden(false);
    // Reset form dulu: efek draft membaca local state, jangan sampai nilai catatan
    // sebelumnya ikut tersimpan sebagai catatan baru.
    setLocalTitle('');
    setLocalContent('');
    setLocalDeadline(getTodayDate());
    setLocalTime('');
    setLocalReminder('none');
    // Belum masuk daftar catatan: baru tersimpan saat user mengetik (lihat efek draft).
    const newId = `note_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    setDraftNoteId(newId);
    setActiveNoteId(newId);
    setIsEditorOpen(true);
  };

  const handleDelete = () => {
    if (!activeNoteId) return;
    if (isDraft) {
      // Draft kosong belum pernah tersimpan, jadi tidak perlu konfirmasi.
      setDraftNoteId(null);
      setActiveNoteId(null);
      setIsEditorOpen(false);
      return;
    }
    setConfirmOpen(true);
  };

  const selectionMode = selectedIds.size > 0;
  const selectedNotes = notes.filter(n => selectedIds.has(n.id));
  const allSelectedHidden = selectedNotes.length > 0 && selectedNotes.every(n => n.hidden);
  const allSelectedPinned = selectedNotes.length > 0 && selectedNotes.every(n => n.isPinned);

  const clearSelection = () => setSelectedIds(new Set());

  const toggleSelected = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const cancelLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  // Tahan lama (450ms) di daftar catatan membuka mode pilih, seperti Google Keep.
  const startLongPress = (id: string) => {
    longPressFired.current = false;
    cancelLongPress();
    longPressTimer.current = window.setTimeout(() => {
      longPressFired.current = true;
      setSelectedIds(prev => new Set(prev).add(id));
    }, 450);
  };

  const handleSelectAll = () => setSelectedIds(new Set(filteredNotes.map(n => n.id)));

  const handleBulkPin = () => {
    const pin = !allSelectedPinned;
    saveNoteSnapshot();
    setNotes(prev => prev.map(n => (selectedIds.has(n.id) ? { ...n, isPinned: pin } : n)));
    showToast(pin ? 'Notes pinned' : 'Notes unpinned', 'success');
    clearSelection();
  };

  const handleBulkHide = () => {
    const hide = !allSelectedHidden;
    saveNoteSnapshot();
    setNotes(prev => prev.map(n => (selectedIds.has(n.id) ? { ...n, hidden: hide } : n)));
    if (hide && activeNoteId && selectedIds.has(activeNoteId) && !showHidden) {
      setActiveNoteId(null);
      setIsEditorOpen(false);
    }
    showToast(hide ? 'Notes hidden' : 'Notes restored', 'success');
    clearSelection();
  };

  const handleBulkDeleteConfirm = () => {
    saveNoteSnapshot();
    setNotes(prev => prev.filter(n => !selectedIds.has(n.id)));
    if (activeNoteId && selectedIds.has(activeNoteId)) {
      setActiveNoteId(null);
      setIsEditorOpen(false);
    }
    setBulkDeleteOpen(false);
    clearSelection();
    showToast('Notes deleted', 'warning');
  };

  const toggleShowHidden = () => {
    const next = !showHidden;
    setShowHidden(next);
    clearSelection();
    if (!next) {
      const active = notes.find(n => n.id === activeNoteId);
      if (active?.hidden) {
        setActiveNoteId(null);
        setIsEditorOpen(false);
      }
    }
  };

  const handleExtractTasks = async () => {
    if (!localContent || !localContent.trim()) {
      showToast('Note content is empty. Write some text first!', 'info');
      return;
    }

    setIsExtracting(true);
    try {
      const apiKey = typeof settings?.geminiApiKey === 'string' ? settings.geminiApiKey : undefined;
      const result = await extractTasks(localContent, apiKey);
      if (result.tasks.length === 0) {
        showToast('No actionable tasks detected in this note.', 'info');
      } else {
        setExtractedTasks(result.tasks);
        setExtractionEngine(result.engine);
        setTargetCatIndex(0);
        setExtractModalOpen(true);
      }
    } catch (err) {
      console.error('Failed to extract tasks', err);
      showToast('Failed to extract tasks', 'error');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleExtractHabits = async () => {
    if (!localContent || !localContent.trim()) {
      showToast('Note content is empty. Write some text first!', 'info');
      return;
    }

    setIsHabitExtracting(true);
    try {
      const apiKey = typeof settings?.geminiApiKey === 'string' ? settings.geminiApiKey : undefined;
      const result = await extractHabits(localContent, apiKey);
      if (result.habits.length === 0) {
        showToast('No schedule / habit entries detected in this note.', 'info');
      } else {
        setExtractedHabits(result.habits);
        setHabitExtractionEngine(result.engine);
        setHabitExtractOpen(true);
      }
    } catch (err) {
      console.error('Failed to extract habits', err);
      showToast('Failed to extract habits', 'error');
    } finally {
      setIsHabitExtracting(false);
    }
  };

  const toggleExtractedHabit = (id: string) => {
    setExtractedHabits(prev => prev.map(h => (h.id === id ? { ...h, selected: !h.selected } : h)));
  };

  const removeExtractedHabit = (id: string) => {
    setExtractedHabits(prev => prev.filter(h => h.id !== id));
  };

  const handleConfirmAddHabits = () => {
    const validHabits = extractedHabits.filter(h => h.selected && h.name.trim().length > 0 && h.time);
    if (validHabits.length === 0) return;
    addHabits(validHabits.map(h => ({ name: h.name.trim(), time: h.time })));
    setHabitExtractOpen(false);
  };

  const toggleExtractedTask = (id: string) => {
    setExtractedTasks(prev => prev.map(t => t.id === id ? { ...t, selected: !t.selected } : t));
  };

  const updateExtractedTaskName = (id: string, name: string) => {
    setExtractedTasks(prev => prev.map(t => t.id === id ? { ...t, name } : t));
  };

  const cycleExtractedTaskPriority = (id: string) => {
    const nextPriority: Record<string, 'low' | 'medium' | 'high'> = {
      low: 'medium',
      medium: 'high',
      high: 'low'
    };
    setExtractedTasks(prev => prev.map(t => t.id === id ? { ...t, priority: nextPriority[t.priority] || 'low' } : t));
  };

  const removeExtractedTask = (id: string) => {
    setExtractedTasks(prev => prev.filter(t => t.id !== id));
  };

  const handleConfirmAddTasks = () => {
    const validTasks = extractedTasks.filter(t => t.selected && t.name.trim().length > 0);
    if (validTasks.length === 0) return;

    batchAddTasks(
      targetCatIndex,
      validTasks.map(t => ({ name: t.name.trim(), priority: t.priority }))
    );
    setExtractModalOpen(false);
  };

  const formatDate = (isoString: string) => {
    const date = new Date(isoString);
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className={`notes-wrapper ${isEditorOpen ? 'is-editor-open' : 'is-list-open'}`}>
      {/* Left Pane: List */}
      <div className="notes-sidebar">
        <div className="notes-sidebar-header">
          <h2>Notes</h2>
          <div className="notes-sidebar-actions">
            <button
              type="button"
              className={`notes-hidden-toggle ${showHidden ? 'active' : ''}`}
              onClick={toggleShowHidden}
              title={showHidden ? 'Back to notes' : 'Show hidden notes'}
            >
              {showHidden ? 'Back' : `Hidden${hiddenCount ? ` (${hiddenCount})` : ''}`}
            </button>
            <button className="btn-new-note" onClick={handleCreateNote}>+ Add note</button>
          </div>
        </div>
        {selectionMode && (
          <div className="notes-bulk-toolbar">
            <div className="notes-bulk-row">
              <button type="button" className="notes-bulk-close" onClick={clearSelection} aria-label="Cancel selection">
                <Icon name="back" size={16} />
              </button>
              <span className="notes-bulk-count">{selectedIds.size} selected</span>
            </div>
            <div className="notes-bulk-row notes-bulk-actions">
              <button type="button" className="notes-bulk-btn" onClick={handleSelectAll}>Select all</button>
              <button type="button" className="notes-bulk-btn" onClick={handleBulkPin}>
                {allSelectedPinned ? 'Unpin' : 'Pin'}
              </button>
              <button type="button" className="notes-bulk-btn" onClick={handleBulkHide}>
                {allSelectedHidden ? 'Unhide' : 'Hide'}
              </button>
              <button type="button" className="notes-bulk-btn is-danger" onClick={() => setBulkDeleteOpen(true)}>Delete</button>
            </div>
          </div>
        )}
        <div className="notes-list">
          {isAppLoading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="note-item">
                <Skeleton type="title" width="70%" />
                <Skeleton type="text" width="40%" className="notes-skeleton-margin" />
              </div>
            ))
          ) : filteredNotes.length === 0 ? (
            <div className="notes-empty-state-padding">
              <p>{showHidden ? 'No hidden notes.' : 'No notes found.'}</p>
            </div>
          ) : (
            groupedNotes.map(group => (
              <div key={group.title} className="notes-group-section">
                <div className="notes-group-header">
                  {group.title === 'Pinned' ? <><Icon name="pin" size={12} /> Pinned</> : group.title}
                </div>
                {group.notesList.map(note => (
                  <div 
                    key={note.id} 
                    className={`note-item ${note.id === activeNoteId ? 'is-active' : ''} ${selectionMode ? 'is-selecting' : ''} ${selectedIds.has(note.id) ? 'is-selected' : ''}`}
                    onPointerDown={() => startLongPress(note.id)}
                    onPointerUp={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onPointerCancel={cancelLongPress}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setSelectedIds(prev => new Set(prev).add(note.id));
                    }}
                    onClick={() => {
                      if (longPressFired.current) {
                        longPressFired.current = false;
                        return;
                      }
                      if (selectionMode) {
                        toggleSelected(note.id);
                        return;
                      }
                      setActiveNoteId(note.id);
                      setIsEditorOpen(true);
                    }}
                  >
                    {selectionMode && (
                      <span className={`note-select-box ${selectedIds.has(note.id) ? 'is-checked' : ''}`}>
                        {selectedIds.has(note.id) && <Icon name="check" size={12} />}
                      </span>
                    )}
                    <h4>{noteDisplayTitle(note)}</h4>
                    <p>{formatDate(note.updatedAt)}</p>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right Pane: Editor */}
      <div className="notes-editor-pane">
        {isAppLoading ? (
          <div className="notes-editor-loading-padding">
            <Skeleton type="title" width="40%" height={32} />
            <Skeleton type="block" height={1} className="notes-editor-divider" />
            <Skeleton type="text" width="100%" />
            <Skeleton type="text" width="90%" />
            <Skeleton type="text" width="95%" />
            <Skeleton type="text" width="80%" />
          </div>
        ) : !activeNoteId || !activeNoteData ? (
          <EmptyState 
            icon={<Icon name="document" />}
            title="Your Notes" 
            description="Select a note from the sidebar or create a new one to start writing." 
          />
        ) : (
          <>
            <div className="notes-editor-header">
              <div className="notes-title-row">
                {/* Tombol kembali khusus mobile saat di editor */}
                <button
                  type="button"
                  className="btn btn-secondary notes-back-btn"
                  onClick={() => setIsEditorOpen(false)}
                  aria-label="Back to notes list"
                  style={{ display: 'none', padding: '6px 10px' }}
                >
                  <Icon name="back" size={16} /> Back
                </button>
                <input 
                  type="text" 
                  className="note-title-input" 
                  value={localTitle}
                  onChange={(e) => setLocalTitle(e.target.value)}
                  placeholder={noteDisplayTitle({ content: localContent })}
                />
              </div>
              <div className="notes-editor-actions" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  className="btn-extract-tasks"
                  onClick={handleExtractTasks}
                  title="Extract Tasks from Note (AI)"
                  disabled={isExtracting || !localContent.trim()}
                  aria-label="Extract tasks"
                >
                  {isExtracting
                    ? <><Icon name="clock" size={14} /> <span className="btn-extract-label">Extracting...</span></>
                    : <><Icon name="tasks" size={14} /> <span className="btn-extract-label">Extract Tasks</span></>}
                </button>
                <button
                  type="button"
                  className="btn-extract-tasks"
                  onClick={handleExtractHabits}
                  title="Extract Habits from Schedule (AI)"
                  disabled={isHabitExtracting || !localContent.trim()}
                  aria-label="Extract habits"
                >
                  {isHabitExtracting
                    ? <><Icon name="clock" size={14} /> <span className="btn-extract-label">Extracting...</span></>
                    : <><Icon name="habits" size={14} /> <span className="btn-extract-label">Extract Habits</span></>}
                </button>
                <button
                  type="button"
                  className="btn-note-history"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  title="Undo"
                  aria-label="Undo"
                >
                  <Icon name="reset" />
                </button>
                <button
                  type="button"
                  className="btn-note-history"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  title="Redo"
                  aria-label="Redo"
                >
                  <Icon name="redo" />
                </button>
                <button
                  type="button"
                  className={`btn-pin-note ${activeNoteData.isPinned ? 'active' : ''}`}
                  onClick={() => updateNote(activeNoteId, { isPinned: !activeNoteData.isPinned })}
                  title={activeNoteData.isPinned ? "Unpin Note" : "Pin Note"}
                  aria-label="Pin note"
                >
                  <Icon name="pin" />
                </button>
                <button
                  type="button"
                  className="btn-delete-note"
                  onClick={handleDelete}
                  title="Delete Note"
                  aria-label="Delete note"
                >
                  <Icon name="trash" />
                </button>
              </div>
            </div>
            <div className="notes-metadata-bar">
              <input type="date" className="form-input" value={localDeadline} onChange={(e) => setLocalDeadline(e.target.value)} title="Deadline" />
              <input type="time" className="form-input" value={localTime} onChange={(e) => setLocalTime(e.target.value)} title="Time" />
              <select className="form-input" value={localReminder} onChange={(e) => setLocalReminder(e.target.value)} title="Reminder">
                <option value="none">No Reminder</option>
                <option value="0">At time of event</option>
                <option value="5">5 minutes before</option>
                <option value="15">15 minutes before</option>
                <option value="60">1 hour before</option>
                <option value="1440">1 day before</option>
              </select>
              <span className={`note-save-status ${saveStatus}`} aria-live="polite">
                {saveStatus === 'saving'
                  ? <><Icon name="clock" size={13} /> Saving…</>
                  : <><Icon name="check" size={13} /> Saved</>}
              </span>
            </div>
            <div className="notes-editor-body">
              <textarea
                className="note-content-textarea"
                value={localContent}
                onChange={(e) => setLocalContent(e.target.value)}
                placeholder="Start typing your note here... (Markdown supported)"
              />
            </div>
          </>
        )}
      </div>

      {extractModalOpen && (
        <div className="extract-modal-overlay">
          <div className="extract-modal-card">
            <div className="extract-modal-header">
              <h3>
                <span className="extract-modal-title"><Icon name="spark" /> Extract Tasks</span>
                <span className="extract-engine-badge">
                  {extractionEngine === 'gemini' ? 'Gemini AI' : 'Smart Local Parser'}
                </span>
              </h3>
              <button
                type="button"
                className="extract-task-remove"
                onClick={() => setExtractModalOpen(false)}
                title="Close"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <div className="extract-modal-body">
              <div className="extract-target-category">
                <label htmlFor="extract-cat-select">Add selected tasks to category:</label>
                <select
                  id="extract-cat-select"
                  className="form-input"
                  value={targetCatIndex}
                  onChange={(e) => setTargetCatIndex(Number(e.target.value))}
                >
                  {appData.map((cat, idx) => (
                    <option key={cat.name || idx} value={idx}>
                      {cat.name || 'Unnamed Category'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="extract-list-toolbar">
                <span className="extract-count-label">
                  {extractedTasks.filter(t => t.selected).length} of {extractedTasks.length} selected
                </span>
                <div className="extract-selection-helpers">
                  <button
                    type="button"
                    className="extract-text-btn"
                    onClick={() => setExtractedTasks(prev => prev.map(t => ({ ...t, selected: true })))}
                  >
                    Select All
                  </button>
                  <span className="extract-divider">•</span>
                  <button
                    type="button"
                    className="extract-text-btn"
                    onClick={() => setExtractedTasks(prev => prev.map(t => ({ ...t, selected: false })))}
                  >
                    Deselect All
                  </button>
                </div>
              </div>

              <div className="extract-task-list">
                {extractedTasks.map(task => (
                  <div key={task.id} className={`extract-task-item ${task.selected ? 'is-selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={task.selected}
                      onChange={() => toggleExtractedTask(task.id)}
                      aria-label="Select task"
                    />
                    <input
                      type="text"
                      className="extract-task-input"
                      value={task.name}
                      onChange={(e) => updateExtractedTaskName(task.id, e.target.value)}
                      placeholder="Task name"
                    />
                    <button
                      type="button"
                      className={`extract-task-priority ${task.priority}`}
                      onClick={() => cycleExtractedTaskPriority(task.id)}
                      title="Click to toggle priority"
                    >
                      {task.priority.toUpperCase()}
                    </button>
                    <button
                      type="button"
                      className="extract-task-remove"
                      onClick={() => removeExtractedTask(task.id)}
                      title="Discard item"
                      aria-label="Discard item"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="extract-modal-footer">
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => setExtractModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={handleConfirmAddTasks}
                disabled={extractedTasks.filter(t => t.selected && t.name.trim().length > 0).length === 0}
              >
                Add {extractedTasks.filter(t => t.selected && t.name.trim().length > 0).length} Task{extractedTasks.filter(t => t.selected && t.name.trim().length > 0).length !== 1 ? 's' : ''} to Tasks
              </button>
            </div>
          </div>
        </div>
      )}

      {habitExtractOpen && (
        <div className="extract-modal-overlay">
          <div className="extract-modal-card">
            <div className="extract-modal-header">
              <h3>
                <span className="extract-modal-title"><Icon name="spark" /> Extract Habits</span>
                <span className="extract-engine-badge">
                  {habitExtractionEngine === 'gemini' ? 'Gemini AI' : 'Smart Local Parser'}
                </span>
              </h3>
              <button
                type="button"
                className="extract-task-remove"
                onClick={() => setHabitExtractOpen(false)}
                title="Close"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <div className="extract-modal-body">
              <div className="extract-list-toolbar">
                <span className="extract-count-label">
                  {extractedHabits.filter(h => h.selected).length} of {extractedHabits.length} selected
                </span>
                <div className="extract-selection-helpers">
                  <button
                    type="button"
                    className="extract-text-btn"
                    onClick={() => setExtractedHabits(prev => prev.map(h => ({ ...h, selected: true })))}
                  >
                    Select All
                  </button>
                  <span className="extract-divider">•</span>
                  <button
                    type="button"
                    className="extract-text-btn"
                    onClick={() => setExtractedHabits(prev => prev.map(h => ({ ...h, selected: false })))}
                  >
                    Deselect All
                  </button>
                </div>
              </div>

              <div className="extract-task-list">
                {extractedHabits.map(habit => (
                  <div key={habit.id} className={`extract-task-item ${habit.selected ? 'is-selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={habit.selected}
                      onChange={() => toggleExtractedHabit(habit.id)}
                      aria-label="Select habit"
                    />
                    <input
                      type="text"
                      className="extract-task-input"
                      value={habit.name}
                      readOnly
                      title={`Time: ${habit.time}`}
                    />
                    <span className="extract-task-priority">{habit.time}</span>
                    <button
                      type="button"
                      className="extract-task-remove"
                      onClick={() => removeExtractedHabit(habit.id)}
                      title="Discard item"
                      aria-label="Discard habit"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="extract-modal-footer">
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => setHabitExtractOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={handleConfirmAddHabits}
                disabled={extractedHabits.filter(h => h.selected && h.name.trim().length > 0 && h.time).length === 0}
              >
                Add {extractedHabits.filter(h => h.selected && h.name.trim().length > 0 && h.time).length} Habit{extractedHabits.filter(h => h.selected && h.name.trim().length > 0 && h.time).length !== 1 ? 's' : ''} to Habits
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmOpen && (
        <div className="modal show">
          <div className="modal-content" style={{ maxWidth: '400px', textAlign: 'center', padding: '24px', borderRadius: '12px' }}>
            <h3>Delete Note</h3>
            <p style={{ margin: '16px 0', color: 'var(--color-muted)' }}>
              Are you sure you want to delete the active note? This action cannot be undone.
            </p>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <button className="btn btn-danger" onClick={() => {
                if (activeNoteId) {
                  deleteNote(activeNoteId);
                  setActiveNoteId(null);
                  setIsEditorOpen(false);
                }
                setConfirmOpen(false);
              }}>Delete</button>
              <button className="btn btn-secondary" onClick={() => setConfirmOpen(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {bulkDeleteOpen && (
        <div className="modal show">
          <div className="modal-content" style={{ maxWidth: '400px', textAlign: 'center', padding: '24px', borderRadius: '12px' }}>
            <h3>Delete {selectedIds.size} Note{selectedIds.size !== 1 ? 's' : ''}</h3>
            <p style={{ margin: '16px 0', color: 'var(--color-muted)' }}>
              Delete the selected notes? This action cannot be undone.
            </p>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <button className="btn btn-danger" onClick={handleBulkDeleteConfirm}>Delete</button>
              <button className="btn btn-secondary" onClick={() => setBulkDeleteOpen(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
