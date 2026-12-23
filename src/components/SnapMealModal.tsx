import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Camera,
  Zap,
  Check,
  Upload,
  Sparkles,
  Edit3,
  Clock,
} from 'lucide-react';
import { db } from '../db';
import { MealLog, MealPlateItem } from '../types';
import { normalizeMealPhrase } from '../utils/normalizer';
import { compressImage, combineMealPhotos, getFoodImageFallback } from '../utils/imageOptimizer';
import { enqueueMealTask } from '../utils/mealQueue';

interface SnapMealModalProps {
  currentDate: string;
  onClose: () => void;
  onRefresh: () => void;
}

export const SnapMealModal: React.FC<SnapMealModalProps> = ({
  currentDate,
  onClose,
  onRefresh,
}) => {
  const [mode, setMode] = useState<'photo' | 'label' | 'type'>('photo');
  const [mealType, setMealType] = useState<MealLog['meal_type']>('lunch');
  const [typedPhrase, setTypedPhrase] = useState('');
  const [photoNote, setPhotoNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const customPhoto = photos[0] || null;
  const [isSubmittingPhotos, setIsSubmittingPhotos] = useState(false);
  const addPhotos = (images: string[]) => {
    setPhotos((previous) => [...previous, ...images].slice(0, 6));
    setHasDraft(false); setQueueMessage(null); setCamError(null);
  };
  const [isCompressing, setIsCompressing] = useState(false);

  // Editable draft state (populated by AI, cache, or manual override)
  const [draftName, setDraftName] = useState('');
  const [draftQuantity, setDraftQuantity] = useState('');
  const [draftCalories, setDraftCalories] = useState('');
  const [draftProtein, setDraftProtein] = useState('');
  const [draftCarbs, setDraftCarbs] = useState('');
  const [draftFat, setDraftFat] = useState('');
  const [draftItems, setDraftItems] = useState<MealPlateItem[]>([]);
  const [hasDraft, setHasDraft] = useState(false);
  const [wasCachedHit, setWasCachedHit] = useState(false);

  const [queueMessage, setQueueMessage] = useState<string | null>(null);
  const [isLogged, setIsLogged] = useState(false);
  const [isLiveCamOpen, setIsLiveCamOpen] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopLiveCam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsLiveCamOpen(false);
  };

  useEffect(() => {
    const rnWebView = (
      window as unknown as { ReactNativeWebView?: { postMessage: (msg: string) => void } }
    )?.ReactNativeWebView;
    if (rnWebView && typeof rnWebView.postMessage === 'function') {
      rnWebView.postMessage(JSON.stringify({ type: 'AYU_REQUEST_MEDIA_PERMISSIONS' }));
    }
    return () => stopLiveCam();
  }, []);

  const handleOpenLiveCam = async () => {
    setCamError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setIsLiveCamOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Camera permission denied or unavailable.';
      setCamError(msg);
      stopLiveCam();
    }
  };

  const handleCaptureLiveFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const isLabel = mode === 'label';
    const maxDim = isLabel ? 512 : 448;
    const quality = isLabel ? 0.72 : 0.68;
    const scale = Math.min(maxDim / video.videoWidth, maxDim / video.videoHeight, 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      addPhotos([canvas.toDataURL('image/jpeg', quality)]);
    }
    stopLiveCam();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setIsCompressing(true);
    const room = Math.max(0, 6 - photos.length);
    try {
      const images = await Promise.all(files.slice(0, room).map((file) => compressImage(file, 640, 640, 0.78)));
      addPhotos(images);
      if (files.length > room) setCamError('You can add up to 6 photos for one meal.');
    } catch {
      setCamError('Could not load the photos. Please try again.');
    } finally { setIsCompressing(false); }
  };

  const populateDraft = (data: {
    display_name: string;
    quantity: string;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    items?: MealPlateItem[];
    cached?: boolean;
  }) => {
    setDraftName(data.display_name);
    setDraftQuantity(data.quantity);
    setDraftCalories(String(data.calories));
    setDraftProtein(String(data.protein_g));
    setDraftCarbs(String(data.carbs_g));
    setDraftFat(String(data.fat_g));
    setDraftItems(data.items || []);
    setWasCachedHit(Boolean(data.cached));
    setHasDraft(true);
  };

  const handleQueuePhoto = async () => {
    if (!customPhoto) return;
    const activeMode = mode === 'label' ? 'label' : 'photo';
    const label =
      photoNote.trim() || (activeMode === 'label' ? 'Nutrition label' : 'Plate photo');

    if (isSubmittingPhotos || isCompressing) return;
    setIsSubmittingPhotos(true);
    try {
      const image = await combineMealPhotos(photos);
      await enqueueMealTask({ date: currentDate, meal_type: mealType, mode: activeMode,
        raw_phrase: label, image_url: image });
      onRefresh();
      setQueueMessage('Meal saved. Analyzing your photos together.');
    } catch (error) {
      setCamError(error instanceof Error ? error.message : 'Could not save the meal. Try again.');
    } finally { setIsSubmittingPhotos(false); }
  };

  const handleQueueOrLookupPhrase = async () => {
    const phrase = typedPhrase.trim();
    if (!phrase) return;

    setQueueMessage(null);
    const normalized = normalizeMealPhrase(phrase);
    const cached = await db.meal_cache.get(normalized);
    if (cached) {
      populateDraft({
        display_name: cached.display_name,
        quantity: cached.quantity || '1 serving',
        calories: cached.calories,
        protein_g: cached.protein_g,
        carbs_g: cached.carbs_g,
        fat_g: cached.fat_g,
        items: cached.items,
        cached: true,
      });
      return;
    }

    await enqueueMealTask({
      date: currentDate,
      meal_type: mealType,
      mode: 'text',
      raw_phrase: phrase,
    });
    onRefresh();
    setQueueMessage('Saved to local queue. AI estimation runs in the background.');
  };

  const handleSnapAnother = () => {
    setPhotos([]);
    setPhotoNote('');
    setTypedPhrase('');
    setHasDraft(false);
    setQueueMessage(null);
  };

  const handleStartManualDraft = () => {
    setQueueMessage(null);
    populateDraft({
      display_name: photoNote.trim() || typedPhrase.trim() || 'Custom Meal',
      quantity: '1 serving',
      calories: 0,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      cached: false,
    });
  };

  const handleLogDraft = async () => {
    const finalName = draftName.trim() || 'Logged Meal';
    const finalQty = draftQuantity.trim() || '1 serving';
    const cal = Math.max(0, Math.round(parseFloat(draftCalories) || 0));
    const pro = Math.max(0, Math.round(parseFloat(draftProtein) || 0));
    const carb = Math.max(0, Math.round(parseFloat(draftCarbs) || 0));
    const fat = Math.max(0, Math.round(parseFloat(draftFat) || 0));
    const normalized = normalizeMealPhrase(finalName);
    const finalImageUrl = customPhoto || getFoodImageFallback(finalName);

    await db.meal_logs.add({
      date: currentDate,
      meal_type: mealType,
      raw_phrase: finalName,
      display_name: finalName,
      quantity: finalQty,
      items: draftItems.length > 0 ? draftItems : undefined,
      calories: cal,
      protein_g: pro,
      carbs_g: carb,
      fat_g: fat,
      logged_at: new Date().toISOString(),
      was_cached: wasCachedHit,
      image_url: finalImageUrl,
    });

    const existingCache = await db.meal_cache.get(normalized);
    await db.meal_cache.put({
      normalized_phrase: normalized,
      display_name: finalName,
      quantity: finalQty,
      items: draftItems.length > 0 ? draftItems : existingCache?.items,
      calories: cal,
      protein_g: pro,
      carbs_g: carb,
      fat_g: fat,
      hit_count: (existingCache?.hit_count || 0) + 1,
      created_at: existingCache?.created_at || new Date().toISOString(),
      last_used_at: new Date().toISOString(),
      image_url: finalImageUrl,
    });

    setIsLogged(true);
    setTimeout(() => {
      onRefresh();
      onClose();
    }, 350);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="full-screen-sheet w-full max-w-[430px] bg-white rounded-t-3xl p-5 border border-cream-200 shadow-2xl flex flex-col gap-3 max-h-[90dvh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex justify-between items-center">
          <div className="flex items-center gap-1.5">
            <Camera size={18} className="text-coral" />
            <b className="text-base font-bold text-ink">Snap meal</b>
          </div>
          <button onClick={onClose} className="p-1 text-ink-mute hover:text-ink">
            <X size={18} />
          </button>
        </div>


        {/* Meal Type Selector */}
        <div className="flex gap-1.5">
          {(['breakfast', 'lunch', 'dinner', 'snack'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setMealType(t)}
              className={`flex-1 min-h-11 py-2.5 rounded-xl text-[13px] font-bold capitalize border transition-colors ${
                mealType === t
                  ? 'bg-coral-light text-coral border-coral/30'
                  : 'bg-cream-100 text-ink-mute border-cream-200'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Mode Content */}
        {(mode === 'photo' || mode === 'label') && (
          <div className="space-y-2.5">
            {isLiveCamOpen ? (
              <div className="h-56 rounded-3xl bg-ink relative overflow-hidden border border-cream-200">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={stopLiveCam}
                    className="px-3 py-2 bg-white/90 text-ink rounded-xl text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCaptureLiveFrame}
                    className="flex-1 py-2 bg-coral hover:bg-coral-hover text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow"
                  >
                    <Camera size={14} />
                    <span>Capture Frame</span>
                  </button>
                </div>
              </div>
            ) : customPhoto ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between"><b className="text-xs text-ink">{photos.length} photo{photos.length > 1 ? 's' : ''} · One meal</b></div>
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
                  {photos.map((photo, index) => (
                    <div key={`${index}-${photo.length}`} className="relative rounded-2xl overflow-hidden border border-cream-200 bg-cream-100 shadow-xs">
                      <img src={photo} alt={`Meal photo ${index + 1}`} className="w-full h-48 object-cover block" />
                      {photos.length > 1 && (
                        <span className="absolute top-2 left-2 bg-ink/75 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                          {index + 1} / {photos.length}
                        </span>
                      )}
                      <button type="button" aria-label={`Remove photo ${index + 1}`} disabled={isSubmittingPhotos}
                        onClick={() => { setPhotos((previous) => previous.filter((_, position) => position !== index)); setHasDraft(false); setQueueMessage(null); }}
                        className="absolute top-2 right-2 bg-white/95 shadow-xs rounded-full p-1.5 text-ink"><X size={15} /></button>
                    </div>
                  ))}
                </div>
                {photos.length < 6 && <div className="grid grid-cols-2 gap-2">
                  <label className="relative overflow-hidden rounded-xl bg-coral-light text-coral text-xs font-bold p-3 text-center cursor-pointer">Take another
                    <input type="file" accept="image/*" capture="environment" onChange={handleFileChange} disabled={isCompressing || isSubmittingPhotos}
                      className="absolute inset-0 opacity-0 w-full h-full" />
                  </label>
                  <label className="relative overflow-hidden rounded-xl bg-cream-100 text-ink text-xs font-bold p-3 text-center cursor-pointer">Add photos
                    <input type="file" accept="image/*" multiple onChange={handleFileChange} disabled={isCompressing || isSubmittingPhotos}
                      className="absolute inset-0 opacity-0 w-full h-full" />
                  </label>
                </div>}
              </div>
            ) : (
              <div className="rounded-3xl bg-cream-100 border-2 border-dashed border-cream-300 p-4 flex flex-col items-center justify-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-coral-light text-coral flex items-center justify-center">
                  <Camera size={22} />
                </div>
                <div className="text-center">
                  <b className="text-xs font-bold text-ink block">
                    {mode === 'label' ? 'Scan Nutrition Facts Label' : 'Capture or Upload Meal'}
                  </b>
                  <span className="text-[11px] text-ink-mute">
                    {isCompressing ? 'Compressing image...' : 'Works offline via Sync Queue too'}
                  </span>
                </div>

                <div className="w-full grid grid-cols-2 gap-2">
                  <label className="relative overflow-hidden bg-coral hover:bg-coral-hover text-white text-xs font-bold py-2.5 px-3 rounded-2xl shadow-xs cursor-pointer flex items-center justify-center gap-1.5 transition-colors">
                    <Camera size={14} />
                    <span>Take Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleFileChange}
                      className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                    />
                  </label>
                  <label className="relative overflow-hidden bg-white hover:bg-cream-50 text-ink border border-cream-200 text-xs font-bold py-2.5 px-3 rounded-2xl shadow-xs cursor-pointer flex items-center justify-center gap-1.5 transition-colors">
                    <Upload size={14} className="text-coral" />
                    <span>Upload Photos</span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleFileChange}
                      className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  onClick={handleOpenLiveCam}
                  className="text-[11px] font-bold text-coral hover:underline"
                >
                  Open In-App Live Camera
                </button>
                {camError && <span className="text-[10px] text-rose text-center">{camError}</span>}
              </div>
            )}

            {camError && <p role="alert" className="text-xs text-rose">{camError}</p>}
            <input
              type="text"
              value={photoNote}
              onChange={(e) => setPhotoNote(e.target.value)}
              placeholder="Optional hint (e.g. 3 idlis with sambar)..."
              className="w-full bg-cream-100 border border-cream-200 rounded-xl px-3 py-2 text-xs text-ink font-medium focus:border-coral focus:outline-none"
            />

            {customPhoto && !hasDraft && !queueMessage && (
              <div className="flex gap-2">
                <button
                  onClick={handleQueuePhoto}
                  disabled={isCompressing || isSubmittingPhotos}
                  className="flex-1 py-2.5 bg-ink hover:bg-ink/90 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5"
                >
                  <Sparkles size={14} className="text-sun" />
                  <span>{isSubmittingPhotos ? 'Saving…' : isCompressing ? 'Preparing photos…' : 'Analyze Meal'}</span>
                </button>
                <button
                  onClick={handleStartManualDraft}
                  className="px-3 py-2.5 bg-cream-100 border border-cream-200 text-ink font-bold rounded-xl text-xs flex items-center gap-1"
                >
                  <Edit3 size={13} />
                  <span>Manual</span>
                </button>
              </div>
            )}
          </div>
        )}

        {mode === 'type' && (
          <div className="bg-cream-100 rounded-2xl p-3.5 flex flex-col gap-2.5 border border-cream-200">
            <label className="text-[11px] font-bold text-ink-mute uppercase">
              Meal Phrase (Checks Local Cache First)
            </label>
            <input
              type="text"
              value={typedPhrase}
              onChange={(e) => setTypedPhrase(e.target.value)}
              placeholder="e.g. 3 idlis with sambar and chutney"
              className="w-full bg-white border border-cream-200 rounded-xl px-3 py-2 text-sm text-ink font-semibold focus:border-coral focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                onClick={handleQueueOrLookupPhrase}
                disabled={!typedPhrase.trim()}
                className="flex-1 py-2.5 bg-ink text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Zap size={14} className="text-sun" />
                <span>Lookup / Queue AI</span>
              </button>
              <button
                onClick={handleStartManualDraft}
                className="px-3 py-2.5 bg-white border border-cream-200 text-ink font-bold rounded-xl text-xs"
              >
                Manual
              </button>
            </div>
          </div>
        )}

        {/* Local Background Queue Banner */}
        {queueMessage && (
          <div className="bg-sun-light border border-sun/40 rounded-2xl p-3 text-xs text-ink space-y-2">
            <div className="flex items-start gap-2">
              <Clock size={15} className="text-coral flex-none mt-0.5" />
              <span className="font-semibold leading-snug">{queueMessage}</span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleSnapAnother}
                className="flex-1 py-1.5 bg-white border border-cream-200 rounded-xl font-bold text-[11px] text-ink"
              >
                Snap Another
              </button>
              <button
                onClick={handleStartManualDraft}
                className="py-1.5 px-3 bg-white border border-cream-200 rounded-xl font-bold text-[11px] text-ink"
              >
                Manual
              </button>
              <button
                onClick={onClose}
                className="px-3 py-1.5 bg-coral text-white rounded-xl font-bold text-[11px]"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* Editable Draft Card (AI / Cache / Manual) */}
        {hasDraft && (
          <div className="bg-cream-100 rounded-2xl p-3 border border-cream-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-coral">
                {wasCachedHit ? 'Cached Match (0 API tokens)' : 'Review & Edit Before Logging'}
              </span>
              {draftItems.length > 0 && (
                <span className="text-[10px] font-semibold text-ink-mute">
                  {draftItems.length} plate items
                </span>
              )}
            </div>

            {draftItems.length > 0 && (
              <div className="space-y-1.5">
                {draftItems.map((it, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col gap-0.5 text-xs bg-white border border-cream-200 px-3 py-2 rounded-xl text-ink"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">
                        {it.name} <span className="text-ink-mute font-normal">· {it.quantity}</span>
                      </span>
                      <span className="font-bold font-mono shrink-0">{it.calories} kcal</span>
                    </div>
                    <span className="text-xs text-ink-mute font-mono">
                      P {it.protein_g}g · C {it.carbs_g}g · F {it.fat_g}g
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold text-ink-mute uppercase block mb-0.5">
                  Meal Name
                </label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full bg-white border border-cream-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-ink focus:border-coral focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-ink-mute uppercase block mb-0.5">
                  Quantity / Portion
                </label>
                <input
                  type="text"
                  value={draftQuantity}
                  onChange={(e) => setDraftQuantity(e.target.value)}
                  className="w-full bg-white border border-cream-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-ink focus:border-coral focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              <div>
                <label className="text-[10px] font-bold text-ink-mute block mb-0.5 text-center">
                  Kcal
                </label>
                <input
                  type="number"
                  value={draftCalories}
                  onChange={(e) => setDraftCalories(e.target.value)}
                  className="w-full bg-white border border-cream-200 rounded-xl px-1.5 py-1.5 text-xs font-mono font-bold text-ink text-center focus:border-coral focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-ink-mute block mb-0.5 text-center">
                  Pro (g)
                </label>
                <input
                  type="number"
                  value={draftProtein}
                  onChange={(e) => setDraftProtein(e.target.value)}
                  className="w-full bg-white border border-cream-200 rounded-xl px-1.5 py-1.5 text-xs font-mono font-bold text-ink text-center focus:border-coral focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-ink-mute block mb-0.5 text-center">
                  Carb (g)
                </label>
                <input
                  type="number"
                  value={draftCarbs}
                  onChange={(e) => setDraftCarbs(e.target.value)}
                  className="w-full bg-white border border-cream-200 rounded-xl px-1.5 py-1.5 text-xs font-mono font-bold text-ink text-center focus:border-coral focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-ink-mute block mb-0.5 text-center">
                  Fat (g)
                </label>
                <input
                  type="number"
                  value={draftFat}
                  onChange={(e) => setDraftFat(e.target.value)}
                  className="w-full bg-white border border-cream-200 rounded-xl px-1.5 py-1.5 text-xs font-mono font-bold text-ink text-center focus:border-coral focus:outline-none"
                />
              </div>
            </div>

            <button
              onClick={handleLogDraft}
              className="w-full py-3 bg-coral hover:bg-coral-hover text-white font-bold rounded-2xl text-sm transition-all shadow-card active:scale-[0.99] flex items-center justify-center gap-1.5"
            >
              {isLogged ? <Check size={18} strokeWidth={3} /> : null}
              <span>{isLogged ? 'Logged & Saved!' : 'Log Meal'}</span>
            </button>
          </div>
        )}

        {/* Segmented Mode Switcher */}
        <div className="flex bg-cream-100 border border-cream-200 rounded-xl p-1 text-sm font-bold text-center">
          <button
            onClick={() => setMode('photo')}
            className={`flex-1 min-h-11 py-2.5 rounded-lg transition-colors ${
              mode === 'photo' ? 'bg-coral text-white' : 'text-ink-mute hover:text-ink'
            }`}
          >
            Photo AI
          </button>
          <button
            onClick={() => setMode('label')}
            className={`flex-1 min-h-11 py-2.5 rounded-lg transition-colors ${
              mode === 'label' ? 'bg-coral text-white' : 'text-ink-mute hover:text-ink'
            }`}
          >
            Label
          </button>
          <button
            onClick={() => setMode('type')}
            className={`flex-1 min-h-11 py-2.5 rounded-lg transition-colors ${
              mode === 'type' ? 'bg-coral text-white' : 'text-ink-mute hover:text-ink'
            }`}
          >
            Type
          </button>

        </div>
      </div>
    </div>
  );
};
