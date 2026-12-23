import { getRoutineArtwork } from '../utils/routineImages';
import React from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import { WorkoutTemplate, WorkoutSession } from '../types';
import { getExerciseReferenceImage } from '../utils/exerciseVisuals';

interface TrainScreenProps {
  currentDate: string;
  sessions: WorkoutSession[];
  templates: WorkoutTemplate[];
  onOpenSessionModal: (template?: WorkoutTemplate) => void;
  onRefresh: () => void;
}

export const TrainScreen: React.FC<TrainScreenProps> = ({
  sessions,
  templates,
  onOpenSessionModal,
}) => {
  return (
    <div className="flex flex-col gap-3.5 pb-2">
      {/* Header */}
      <div className="flex justify-between items-center px-1">
        <div>
          <small className="text-ink-mute text-xs block font-medium">Choose your routine</small>
          <b className="text-xl font-bold tracking-tight text-ink">Train</b>
        </div>
        <span className="text-xs text-ink-mute">{sessions.length} logged today</span>
      </div>

      {/* Routine Cards (Rendered dynamically from templates) */}
      <div className="grid grid-cols-2 gap-3">
        {templates.map((tmpl) => {
          const artwork = getRoutineArtwork(tmpl.name, tmpl.category);
          return (
            <button
              key={tmpl.id}
              onClick={() => onOpenSessionModal(tmpl)}
              className="group w-full rounded-3xl bg-white text-ink border border-cream-200 overflow-hidden flex flex-col text-left shadow-card hover:border-coral/40 active:scale-[0.98] transition-all"
            >
              <div role="img" aria-label={`${tmpl.name} workout`} className="w-full aspect-square bg-[#FFF9F3]"
                style={{ backgroundImage: `url(${artwork.imageUrl})`, backgroundSize: '200% 200%', backgroundPosition: artwork.backgroundPosition }} />
              <div className="w-full p-3 pt-2.5">
                <div className="flex justify-between items-start gap-1">
                  <b className="text-base font-bold leading-tight">{tmpl.name}</b>
                  <ArrowUpRight size={17} className="text-coral shrink-0 mt-0.5" />
                </div>
                <small className="block mt-1.5 text-[11px] text-ink-mute font-medium capitalize">{tmpl.exercises.length} exercises · {tmpl.category}</small>
                <span className="inline-block mt-2 text-[11px] font-bold text-coral">Start session</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Start Empty Workout CTA */}
      <button
        onClick={() => onOpenSessionModal()}
        className="w-full py-3.5 bg-coral hover:bg-coral-hover text-white font-bold rounded-2xl text-xs flex items-center justify-center gap-1.5 shadow-card transition-all active:scale-[0.99]"
      >
        <Plus size={16} />
        <span>Start empty workout</span>
      </button>

      {/* Today's Completed Sessions */}
      {sessions.length > 0 && (
        <div className="mt-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-ink-mute mb-2 px-1">
            Completed Today
          </h3>
          <div className="space-y-2">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="bg-white border border-cream-200 rounded-2xl p-3.5 shadow-card text-xs space-y-2"
              >
                <div className="flex justify-between items-center">
                  <b className="text-sm font-bold text-ink">{sess.name}</b>
                  <span className="text-ink-mute font-mono text-[11px]">
                    {sess.exercises.length} exercises
                  </span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5 scrollbar-none">
                  {sess.exercises.map((e, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-1.5 bg-cream-100 border border-cream-200 rounded-xl px-2 py-1 flex-none"
                    >
                      <img
                        src={getExerciseReferenceImage(e.name).imageUrl}
                        alt={e.name}
                        className="w-6 h-6 rounded-md object-contain"
                      />
                      <span className="text-[11px] font-semibold text-ink">{e.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
