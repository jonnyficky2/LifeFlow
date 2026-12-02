import { Icon } from '../../components/ui/Icon';
import React, { useState, useMemo } from 'react';
import { useAppContext } from '../../context/AppContext';
import { useTaskContext } from '../../context/TaskContext';
import { Skeleton } from '../../components/ui/Skeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { toDateKey } from '../../utils/date';
import './Calendar.css';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const Calendar: React.FC = () => {
  const { isAppLoading } = useAppContext();
  const { appData, setTaskModalOpen, setEditingTask } = useTaskContext();
  
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Extract all tasks with their original indices for editing
  const allTasks = useMemo(() => {
    const tasksWithIndices: Array<any> = [];
    appData.forEach((cat, catIndex) => {
      cat.tasks?.forEach((task, taskIndex) => {
        tasksWithIndices.push({ ...task, catIndex, taskIndex });
      });
    });
    return tasksWithIndices;
  }, [appData]);

  // Calendar logic
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const getDaysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
  const getFirstDayOfMonth = (y: number, m: number) => new Date(y, m, 1).getDay();

  const daysInMonth = getDaysInMonth(year, month);
  const firstDay = getFirstDayOfMonth(year, month);

  const prevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const nextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };

  const handleTaskClick = (e: React.MouseEvent, catIndex: number, taskIndex: number) => {
    e.stopPropagation(); // Prevent triggering cell selection
    setEditingTask({ catIndex, taskIndex });
    setTaskModalOpen(true);
  };

  // Generate calendar cells
  const cells = [];
  // Padding for previous month
  for (let i = 0; i < firstDay; i++) {
    cells.push({ type: 'empty', key: `empty-${i}` });
  }

  // Actual days
  for (let day = 1; day <= daysInMonth; day++) {
    const dateString = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    
    // Find tasks for this day
    const dayTasks = allTasks.filter(t => t.deadline === dateString);
    
    cells.push({ 
      type: 'day', 
      key: dateString, 
      day, 
      dateString,
      tasks: dayTasks
    });
  }

  const todayStr = toDateKey();

  // Selected date tasks
  const selectedTasks = useMemo(() => {
    if (!selectedDate) return [];
    return allTasks.filter(t => t.deadline === selectedDate);
  }, [selectedDate, allTasks]);

  return (
    <div className="calendar-container">
      <div className="calendar-header">
        <button className="calendar-nav-btn" aria-label="Previous Month" onClick={prevMonth}>&lt; Prev</button>
        <h2>
          {currentDate.toLocaleString('default', { month: 'long' })} {year}
        </h2>
        <button className="calendar-nav-btn" aria-label="Next Month" onClick={nextMonth}>Next &gt;</button>
      </div>

      <div className="calendar-grid-header">
        {DAY_NAMES.map(name => (
          <div key={name} className="calendar-day-name">{name}</div>
        ))}
      </div>

      <div className="calendar-grid">
        {isAppLoading ? (
          Array.from({ length: 35 }).map((_, i) => (
            <div key={`skel-${i}`} className="calendar-cell">
              <Skeleton type="circle" width={24} height={24} className="calendar-skeleton-cell-margin" />
              <Skeleton type="text" width="80%" />
              <Skeleton type="text" width="60%" />
            </div>
          ))
        ) : cells.map(cell => {
          if (cell.type === 'empty') {
            return <div key={cell.key} className="calendar-cell is-empty"></div>;
          }

          const isToday = cell.dateString === todayStr;
          const isSelected = cell.dateString === selectedDate;

          return (
            <div 
              key={cell.key} 
              className={`calendar-cell ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}`}
              onClick={() => setSelectedDate(cell.dateString as string)}
              tabIndex={0}
              role="button"
              aria-label={`View tasks for ${cell.dateString}`}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  setSelectedDate(cell.dateString as string);
                }
              }}
            >
              <div className="calendar-date-number">{cell.day}</div>
              <div className="calendar-task-wrapper">
                {cell.tasks?.slice(0, 3).map((task, idx) => (
                  <div 
                    key={idx} 
                    className={`calendar-task-indicator priority-${task.priority || 'low'}`}
                    onClick={(e) => handleTaskClick(e, task.catIndex, task.taskIndex)}
                    tabIndex={0}
                    role="button"
                    aria-label={`Edit task ${task.name}`}
                    onKeyDown={(e) => {
                      if (e.key === ' ' || e.key === 'Enter') {
                        e.preventDefault();
                        handleTaskClick(e as any, task.catIndex, task.taskIndex);
                      }
                    }}
                  >
                    {task.name}
                  </div>
                ))}
                {(cell.tasks?.length || 0) > 3 && (
                  <div className="calendar-more-tasks">+{(cell.tasks?.length || 0) - 3} more</div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {selectedDate && (
        <div className="calendar-selected-details">
          <h3>Tasks for {selectedDate}</h3>
          
          {selectedTasks.length > 0 ? (
            <div className="calendar-selected-tasks-list">
               {selectedTasks.map((t, idx) => (
                <div 
                  key={idx} 
                  role="button"
                  tabIndex={0}
                  aria-label={`Edit task ${t.name}`}
                  className="calendar-selected-task-item"
                  onClick={(e) => handleTaskClick(e, t.catIndex, t.taskIndex)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleTaskClick(e as any, t.catIndex, t.taskIndex);
                    }
                  }}
                >
                  <div className={`calendar-selected-task-priority priority-${t.priority || 'low'}`}></div>
                  <span className={`calendar-selected-task-name ${t.done ? 'is-done' : ''}`}>
                    {t.name}
                  </span>
                  <span className="calendar-selected-task-edit-btn"><Icon name="edit" /> Edit</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="calendar-empty-state-wrapper">
              <EmptyState 
                icon={<Icon name="calendar" />}
                title="Free Day!" 
                description="No tasks are due on this date. Enjoy your time!" 
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
