import React, { useState, useEffect } from 'react';
import { X, Plus, Check, Sparkles, Trash2 } from 'lucide-react';
import { WorkoutTemplate, ExerciseSet } from '../types';
import { db } from '../db';
import { getExerciseReferenceImage } from '../utils/exerciseVisuals';

interface WorkoutSessionModalProps {
  currentDate: string;
  template?: WorkoutTemplate;
  onClose: () => void;
  onRefresh: () => void;
}

export const WorkoutSessionModal: React.FC<WorkoutSessionModalProps> = ({
  currentDate,
  template,
  onClose,
  onRefresh,
}) => {
  const [sessionName, setSessionName] = useState(
    template ? template.name : 'Custom Strength Workout'
  );
  const [memoryLoaded, setMemoryLoaded] = useState(false);

  interface LocalExercise {
    name: string;
    sets: ExerciseSet[];
  }

  const [exercises, setExercises] = useState<LocalExercise[]>([]);

  useEffect(() => {
    async function loadPreviousMemory() {
      if (!template) {
        setExercises([
          {
            name: 'Barbell Bench Press',
            sets: [
              { set_number: 1, weight_kg: 60, reps: 10 },
              { set_number: 2, weight_kg: 60, reps: 10 },
              { set_number: 3, weight_kg: 60, reps: 8 },
            ],
          },
        ]);
        return;
      }

      const lastSession = await db.workout_sessions
        .where('template_id')
        .equals(template.id)
        .reverse()
        .first();

      if (lastSession && lastSession.exercises.length > 0) {
        setExercises(
          lastSession.exercises.map((ex) => ({
            name: ex.name,
            sets: ex.sets.map((s, idx) => ({
              set_number: idx + 1,
              weight_kg: s.weight_kg,
              reps: s.reps,
            })),
          }))
        );
        setMemoryLoaded(true);
      } else {
        setExercises(
          template.exercises.map((ex) => ({
            name: ex.name,
            sets: Array.from({ length: ex.target_sets || 3 }).map((_, idx) => ({
              set_number: idx + 1,
              weight_kg: ex.default_weight_kg || 50,
              reps: ex.default_reps || 10,
            })),
          }))
        );
      }
    }

    loadPreviousMemory();
  }, [template]);

  const handleAddExercise = () => {
    setExercises((prev) => [
      ...prev,
      {
        name: 'New Exercise',
        sets: [
          { set_number: 1, weight_kg: 20, reps: 10 },
          { set_number: 2, weight_kg: 20, reps: 10 },
          { set_number: 3, weight_kg: 20, reps: 10 },
        ],
      },
    ]);
  };

  const handleUpdateExerciseName = (exIndex: number, name: string) => {
    setExercises((prev) => {
      const copy = [...prev];
      copy[exIndex] = { ...copy[exIndex], name };
      return copy;
    });
  };

  const handleRemoveExercise = (exIndex: number) => {
    setExercises((prev) => prev.filter((_, i) => i !== exIndex));
  };

  const handleAddSet = (exIndex: number) => {
    setExercises((prev) => {
      const copy = [...prev];
      const targetEx = { ...copy[exIndex], sets: [...copy[exIndex].sets] };
      const lastSet = targetEx.sets[targetEx.sets.length - 1];
      targetEx.sets.push({
        set_number: targetEx.sets.length + 1,
        weight_kg: lastSet ? lastSet.weight_kg : 50,
        reps: lastSet ? lastSet.reps : 10,
      });
      copy[exIndex] = targetEx;
      return copy;
    });
  };

  const handleUpdateSet = (
    exIndex: number,
    setIndex: number,
    field: 'weight_kg' | 'reps',
    value: number
  ) => {
    setExercises((prev) => {
      const copy = [...prev];
      const setsCopy = [...copy[exIndex].sets];
      setsCopy[setIndex] = { ...setsCopy[setIndex], [field]: value };
      copy[exIndex] = { ...copy[exIndex], sets: setsCopy };
      return copy;
    });
  };

  const handleSaveSession = async () => {
    const now = new Date().toISOString();
    await db.workout_sessions.add({
      template_id: template?.id,
      name: sessionName.trim() || 'Workout Session',
      date: currentDate,
      started_at: now,
      completed_at: now,
      duration_minutes: 0,
      rpe: 0,
      exercises,
    });

    onRefresh();
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="full-screen-sheet w-full max-w-[430px] bg-cream-100 border border-cream-200 rounded-t-3xl overflow-hidden shadow-2xl max-h-[90dvh] flex flex-col"
      >
        {/* Bold Orange Core Theme Header */}
        <div className="bg-coral text-white px-5 py-4 flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0">
            <input
              type="text"
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
              className="w-full text-lg font-extrabold text-white placeholder-white/70 leading-tight bg-transparent focus:outline-none border-b border-transparent focus:border-white/70"
            />
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[11px] font-mono text-white/85">{currentDate}</span>
              {memoryLoaded && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-coral bg-white px-2.5 py-0.5 rounded-full shadow-xs">
                  <Sparkles size={10} /> Pre-filled
                </span>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-white/20 text-white hover:bg-white/30 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Exercises List with Larger Orange + White Cards & Reference Visuals */}
        <div className="min-h-0 overflow-y-auto space-y-3 p-4">
          {exercises.map((ex, exIdx) => {
            const refVisual = getExerciseReferenceImage(ex.name);
            return (
              <div
                key={exIdx}
                className="bg-white border-2 border-coral/20 rounded-3xl p-3.5 shadow-card"
              >
                <div className="flex items-center gap-3 mb-3">
                  <img
                    src={refVisual.imageUrl}
                    alt={ex.name}
                    className="w-16 h-16 rounded-2xl border-2 border-coral/25 bg-cream-100 flex-none object-contain p-0.5"
                  />
                  <div className="flex-1 min-w-0">
                    <input
                      type="text"
                      value={ex.name}
                      onChange={(e) => handleUpdateExerciseName(exIdx, e.target.value)}
                      className="w-full text-sm font-extrabold text-ink bg-transparent focus:outline-none border-b border-transparent focus:border-coral"
                    />
                    <span className="text-[11px] text-ink-mute block truncate mt-0.5">
                      {refVisual.cue}
                    </span>
                  </div>
                  <button
                    onClick={() => handleAddSet(exIdx)}
                    className="px-2.5 py-1.5 bg-coral hover:bg-coral-hover text-white text-[11px] font-bold rounded-xl flex items-center gap-1 shadow-xs flex-none"
                  >
                    <Plus size={12} /> Set
                  </button>
                  {exercises.length > 1 && (
                    <button
                      onClick={() => handleRemoveExercise(exIdx)}
                      className="p-1.5 text-ink-mute hover:text-rose"
                      title="Remove exercise"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-12 gap-2 text-[10px] font-mono text-ink-mute uppercase font-bold px-1">
                    <span className="col-span-2 text-center">Set</span>
                    <span className="col-span-5 text-center">Weight (kg)</span>
                    <span className="col-span-5 text-center">Reps</span>
                  </div>

                  {ex.sets.map((s, sIdx) => (
                    <div key={sIdx} className="grid grid-cols-12 gap-2 items-center font-mono">
                      <span className="col-span-2 text-xs text-coral bg-coral-light font-extrabold py-2.5 rounded-xl text-center">
                        #{s.set_number}
                      </span>
                      <div className="col-span-5">
                        <input
                          type="number"
                          step="0.5"
                          value={s.weight_kg}
                          onChange={(e) =>
                            handleUpdateSet(exIdx, sIdx, 'weight_kg', parseFloat(e.target.value) || 0)
                          }
                          className="w-full bg-cream-50 border-2 border-cream-200 rounded-xl px-2 py-2 text-sm text-ink font-mono font-extrabold text-center focus:border-coral focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div className="col-span-5">
                        <input
                          type="number"
                          value={s.reps}
                          onChange={(e) =>
                            handleUpdateSet(exIdx, sIdx, 'reps', parseInt(e.target.value, 10) || 0)
                          }
                          className="w-full bg-cream-50 border-2 border-cream-200 rounded-xl px-2 py-2 text-sm text-ink font-mono font-extrabold text-center focus:border-coral focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={handleAddExercise}
            className="w-full py-3 bg-white hover:bg-coral-light/40 border-2 border-dashed border-coral/40 rounded-2xl text-xs font-bold text-coral flex items-center justify-center gap-1.5"
          >
            <Plus size={15} />
            <span>Add Exercise</span>
          </button>
        </div>

        {/* Submit */}
        <div className="p-4 pt-2 bg-cream-100 border-t border-cream-200">
          <button
            onClick={handleSaveSession}
            className="w-full py-4 bg-coral hover:bg-coral-hover text-white font-extrabold rounded-2xl text-sm flex items-center justify-center gap-2 transition-colors shadow-fab"
          >
            <Check size={18} />
            <span>Save Workout Session</span>
          </button>
        </div>
      </div>
    </div>
  );
};
