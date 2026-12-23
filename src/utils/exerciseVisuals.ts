const toSvgDataUri = (svgBody: string): string => {
  const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80"><rect width="80" height="80" rx="18" fill="#FFF9F3"/>${svgBody}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(full)}`;
};

const BENCH_SVG = toSvgDataUri(`
  <rect x="14" y="50" width="52" height="6" rx="3" fill="#1A1033"/>
  <rect x="20" y="56" width="5" height="12" rx="2" fill="#7A6F8F"/>
  <rect x="55" y="56" width="5" height="12" rx="2" fill="#7A6F8F"/>
  <circle cx="24" cy="43" r="5" fill="#1A1033"/>
  <rect x="28" y="42" width="24" height="7" rx="3.5" fill="#1A1033"/>
  <line x1="38" y1="43" x2="38" y2="23" stroke="#FF5C35" stroke-width="4" stroke-linecap="round"/>
  <line x1="16" y1="22" x2="64" y2="22" stroke="#1A1033" stroke-width="3.5" stroke-linecap="round"/>
  <rect x="14" y="15" width="6" height="14" rx="2" fill="#FF5C35"/>
  <rect x="60" y="15" width="6" height="14" rx="2" fill="#FF5C35"/>
`);

const INCLINE_SVG = toSvgDataUri(`
  <line x1="18" y1="60" x2="54" y2="40" stroke="#1A1033" stroke-width="6" stroke-linecap="round"/>
  <rect x="22" y="56" width="5" height="12" rx="2" fill="#7A6F8F"/>
  <rect x="46" y="48" width="5" height="20" rx="2" fill="#7A6F8F"/>
  <circle cx="47" cy="32" r="5" fill="#1A1033"/>
  <line x1="44" y1="36" x2="44" y2="18" stroke="#FF5C35" stroke-width="4" stroke-linecap="round"/>
  <rect x="36" y="14" width="16" height="6" rx="2" fill="#1A1033"/>
`);

const OVERHEAD_SVG = toSvgDataUri(`
  <circle cx="40" cy="32" r="5.5" fill="#1A1033"/>
  <rect x="34" y="39" width="12" height="18" rx="4" fill="#1A1033"/>
  <line x1="36" y1="57" x2="34" y2="70" stroke="#1A1033" stroke-width="4.5" stroke-linecap="round"/>
  <line x1="44" y1="57" x2="46" y2="70" stroke="#1A1033" stroke-width="4.5" stroke-linecap="round"/>
  <line x1="34" y1="41" x2="26" y2="20" stroke="#FF5C35" stroke-width="3.5" stroke-linecap="round"/>
  <line x1="46" y1="41" x2="54" y2="20" stroke="#FF5C35" stroke-width="3.5" stroke-linecap="round"/>
  <line x1="14" y1="19" x2="66" y2="19" stroke="#1A1033" stroke-width="3.5" stroke-linecap="round"/>
  <rect x="12" y="13" width="5" height="12" rx="2" fill="#FF5C35"/>
  <rect x="63" y="13" width="5" height="12" rx="2" fill="#FF5C35"/>
`);

const DEADLIFT_SVG = toSvgDataUri(`
  <circle cx="48" cy="28" r="5.5" fill="#1A1033"/>
  <line x1="44" y1="34" x2="30" y2="48" stroke="#1A1033" stroke-width="7" stroke-linecap="round"/>
  <line x1="30" y1="48" x2="36" y2="66" stroke="#1A1033" stroke-width="5" stroke-linecap="round"/>
  <line x1="44" y1="35" x2="44" y2="56" stroke="#FF5C35" stroke-width="3.5" stroke-linecap="round"/>
  <line x1="14" y1="58" x2="66" y2="58" stroke="#1A1033" stroke-width="3.5" stroke-linecap="round"/>
  <circle cx="17" cy="58" r="9" fill="#FF5C35"/>
  <circle cx="63" cy="58" r="9" fill="#FF5C35"/>
`);

const PULLUP_SVG = toSvgDataUri(`
  <line x1="12" y1="16" x2="68" y2="16" stroke="#1A1033" stroke-width="4.5" stroke-linecap="round"/>
  <line x1="28" y1="16" x2="34" y2="34" stroke="#FF5C35" stroke-width="3.5" stroke-linecap="round"/>
  <line x1="52" y1="16" x2="46" y2="34" stroke="#FF5C35" stroke-width="3.5" stroke-linecap="round"/>
  <circle cx="40" cy="27" r="5" fill="#1A1033"/>
  <rect x="34" y="34" width="12" height="19" rx="4" fill="#1A1033"/>
  <line x1="37" y1="53" x2="36" y2="68" stroke="#1A1033" stroke-width="4" stroke-linecap="round"/>
  <line x1="43" y1="53" x2="44" y2="68" stroke="#1A1033" stroke-width="4" stroke-linecap="round"/>
`);

const ROW_SVG = toSvgDataUri(`
  <rect x="16" y="48" width="14" height="18" rx="3" fill="#7A6F8F"/>
  <circle cx="38" cy="26" r="5" fill="#1A1033"/>
  <line x1="36" y1="32" x2="26" y2="48" stroke="#1A1033" stroke-width="7" stroke-linecap="round"/>
  <line x1="26" y1="48" x2="24" y2="66" stroke="#1A1033" stroke-width="4.5" stroke-linecap="round"/>
  <line x1="36" y1="34" x2="54" y2="36" stroke="#FF5C35" stroke-width="3.5" stroke-linecap="round"/>
  <line x1="54" y1="36" x2="66" y2="36" stroke="#1A1033" stroke-width="3" stroke-dasharray="4 3"/>
  <rect x="52" y="31" width="5" height="10" rx="2" fill="#FF5C35"/>
`);

const SQUAT_SVG = toSvgDataUri(`
  <line x1="14" y1="26" x2="66" y2="26" stroke="#1A1033" stroke-width="3.5" stroke-linecap="round"/>
  <rect x="12" y="19" width="5" height="14" rx="2" fill="#FF5C35"/>
  <rect x="63" y="19" width="5" height="14" rx="2" fill="#FF5C35"/>
  <circle cx="40" cy="21" r="5" fill="#1A1033"/>
  <line x1="40" y1="27" x2="32" y2="46" stroke="#1A1033" stroke-width="7" stroke-linecap="round"/>
  <line x1="32" y1="46" x2="48" y2="49" stroke="#FF5C35" stroke-width="5" stroke-linecap="round"/>
  <line x1="48" y1="49" x2="43" y2="67" stroke="#1A1033" stroke-width="5" stroke-linecap="round"/>
`);

const LUNGE_SVG = toSvgDataUri(`
  <circle cx="40" cy="20" r="5" fill="#1A1033"/>
  <rect x="35" y="27" width="10" height="18" rx="4" fill="#1A1033"/>
  <line x1="40" y1="44" x2="56" y2="48" stroke="#FF5C35" stroke-width="5" stroke-linecap="round"/>
  <line x1="56" y1="48" x2="56" y2="67" stroke="#1A1033" stroke-width="4.5" stroke-linecap="round"/>
  <line x1="36" y1="44" x2="24" y2="56" stroke="#1A1033" stroke-width="4.5" stroke-linecap="round"/>
  <line x1="24" y1="56" x2="18" y2="67" stroke="#1A1033" stroke-width="4.5" stroke-linecap="round"/>
`);

const RUN_SVG = toSvgDataUri(`
  <circle cx="48" cy="20" r="5" fill="#1A1033"/>
  <line x1="45" y1="26" x2="36" y2="44" stroke="#1A1033" stroke-width="6.5" stroke-linecap="round"/>
  <line x1="43" y1="30" x2="56" y2="36" stroke="#FF5C35" stroke-width="3.5" stroke-linecap="round"/>
  <line x1="43" y1="30" x2="30" y2="36" stroke="#FF5C35" stroke-width="3.5" stroke-linecap="round"/>
  <line x1="36" y1="44" x2="52" y2="54" stroke="#1A1033" stroke-width="4.5" stroke-linecap="round"/>
  <line x1="52" y1="54" x2="48" y2="67" stroke="#1A1033" stroke-width="4.5" stroke-linecap="round"/>
  <line x1="36" y1="44" x2="22" y2="56" stroke="#FF5C35" stroke-width="4.5" stroke-linecap="round"/>
`);

const GENERIC_DUMBBELL_SVG = toSvgDataUri(`
  <rect x="16" y="30" width="8" height="20" rx="3" fill="#FF5C35"/>
  <rect x="24" y="25" width="7" height="30" rx="3" fill="#1A1033"/>
  <rect x="31" y="37" width="18" height="6" rx="2" fill="#7A6F8F"/>
  <rect x="49" y="25" width="7" height="30" rx="3" fill="#1A1033"/>
  <rect x="56" y="30" width="8" height="20" rx="3" fill="#FF5C35"/>
`);

export function getExerciseReferenceImage(exerciseName: string): {
  imageUrl: string;
  cue: string;
} {
  const lower = (exerciseName || '').toLowerCase();

  if (lower.includes('incline')) {
    return { imageUrl: INCLINE_SVG, cue: '30-45 deg bench · upper chest' };
  }
  if (lower.includes('bench') || lower.includes('chest press') || lower.includes('push-up')) {
    return { imageUrl: BENCH_SVG, cue: 'Retract scapulae · bar to mid-chest' };
  }
  if (lower.includes('overhead') || lower.includes('shoulder press') || lower.includes('ohp')) {
    return { imageUrl: OVERHEAD_SVG, cue: 'Brace core · press vertically' };
  }
  if (lower.includes('romanian') || lower.includes('rdl')) {
    return { imageUrl: DEADLIFT_SVG, cue: 'Soft knees · hinge hips back' };
  }
  if (lower.includes('deadlift')) {
    return { imageUrl: DEADLIFT_SVG, cue: 'Flat back · drive through heels' };
  }
  if (lower.includes('pull-up') || lower.includes('pullup') || lower.includes('chin-up') || lower.includes('lat')) {
    return { imageUrl: PULLUP_SVG, cue: 'Full hang · chest to bar' };
  }
  if (lower.includes('row')) {
    return { imageUrl: ROW_SVG, cue: 'Pull elbows back · squeeze lats' };
  }
  if (lower.includes('squat')) {
    return { imageUrl: SQUAT_SVG, cue: 'Knees track toes · break parallel' };
  }
  if (lower.includes('lunge') || lower.includes('split')) {
    return { imageUrl: LUNGE_SVG, cue: 'Upright torso · 90 deg front knee' };
  }
  if (lower.includes('run') || lower.includes('cardio') || lower.includes('jog') || lower.includes('cycle')) {
    return { imageUrl: RUN_SVG, cue: 'Conversational Zone 2 pace' };
  }

  return { imageUrl: GENERIC_DUMBBELL_SVG, cue: 'Controlled eccentric · full ROM' };
}
