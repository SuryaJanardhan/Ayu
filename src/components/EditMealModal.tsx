import { formatMealTime } from '../utils/date';
import React, { useState, useRef } from 'react';
import { X, Check, Upload, Camera, Trash2 } from 'lucide-react';
import { portionAmount, scaleItemQuantity } from '../utils/portion';
import { MealLog } from '../types';
import { db } from '../db';
import { normalizeMealPhrase } from '../utils/normalizer';
import { compressImage, getFoodImageFallback } from '../utils/imageOptimizer';

interface EditMealModalProps {
  meal: MealLog;
  onClose: () => void;
  onRefresh: () => void;
}

export const EditMealModal: React.FC<EditMealModalProps> = ({
  meal,
  onClose,
  onRefresh,
}) => {
  const [name, setName] = useState(meal.display_name);
  const [quantity, setQuantity] = useState(String(portionAmount(meal.quantity)));
  const [currentPortion, setCurrentPortion] = useState(portionAmount(meal.quantity));
  const [mealType, setMealType] = useState<MealLog['meal_type']>(meal.meal_type || 'lunch');
  const [calories, setCalories] = useState(String(meal.calories));
  const [protein, setProtein] = useState(String(meal.protein_g));
  const [carbs, setCarbs] = useState(String(meal.carbs_g));
  const [fat, setFat] = useState(String(meal.fat_g));
  const [items, setItems] = useState(meal.items || []);
  const [photoUrl, setPhotoUrl] = useState<string>(
    meal.image_url || getFoodImageFallback(meal.display_name)
  );
  const [isCompressing, setIsCompressing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressing(true);
    try {
      const compressed = await compressImage(file, 512, 512, 0.72);
      setPhotoUrl(compressed);
    } catch (err) {
      console.error('Failed to compress image:', err);
    } finally {
      setIsCompressing(false);
    }
  };

  const applyPortionMultiplier = (amount: number) => {
    if (!Number.isFinite(amount) || amount <= 0) { setQuantity(String(currentPortion)); return; }
    const factor = amount / currentPortion;
    setCalories(String(Math.round((parseFloat(calories) || 0) * factor)));
    setProtein(String(Math.round((parseFloat(protein) || 0) * factor)));
    setCarbs(String(Math.round((parseFloat(carbs) || 0) * factor)));
    setFat(String(Math.round((parseFloat(fat) || 0) * factor)));
    setItems((previous) => previous.map((item) => ({ ...item,
      calories: Math.round(item.calories * factor), protein_g: Math.round(item.protein_g * factor),
      carbs_g: Math.round(item.carbs_g * factor), fat_g: Math.round(item.fat_g * factor),
      quantity: scaleItemQuantity(item.quantity, factor),
    })));
    setQuantity(String(amount));
    setCurrentPortion(amount);
  };

  const handleRemovePlateItem = (idx: number) => {
    const target = items[idx];
    if (!target) return;
    setCalories(String(Math.max(0, Math.round((parseFloat(calories) || 0) - target.calories))));
    setProtein(String(Math.max(0, Math.round((parseFloat(protein) || 0) - target.protein_g))));
    setCarbs(String(Math.max(0, Math.round((parseFloat(carbs) || 0) - target.carbs_g))));
    setFat(String(Math.max(0, Math.round((parseFloat(fat) || 0) - target.fat_g))));
    setItems(items.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (!meal.id) return;
    const finalName = name.trim() || meal.display_name;
    const finalQty = String(Number(quantity) > 0 ? Number(quantity) : currentPortion);
    const cal = Math.max(0, Math.round(parseFloat(calories) || 0));
    const pro = Math.max(0, Math.round(parseFloat(protein) || 0));
    const carb = Math.max(0, Math.round(parseFloat(carbs) || 0));
    const f = Math.max(0, Math.round(parseFloat(fat) || 0));

    await db.meal_logs.update(meal.id, {
      display_name: finalName,
      quantity: finalQty,
      meal_type: mealType,
      items: items.length > 0 ? items : undefined,
      calories: cal,
      protein_g: pro,
      carbs_g: carb,
      fat_g: f,
      image_url: photoUrl,
    });

    const normalized = normalizeMealPhrase(finalName);
    const existingCache = await db.meal_cache.get(normalized);
    await db.meal_cache.put({
      ai_model: meal.ai_model,
      normalized_phrase: normalized,
      display_name: finalName,
      quantity: finalQty,
      items: items.length > 0 ? items : existingCache?.items,
      calories: cal,
      protein_g: pro,
      carbs_g: carb,
      fat_g: f,
      hit_count: (existingCache?.hit_count || 0) + 1,
      created_at: existingCache?.created_at || new Date().toISOString(),
      last_used_at: new Date().toISOString(),
      image_url: photoUrl,
    });

    onRefresh();
    onClose();
  };

  const handleDelete = async () => {
    if (!meal.id) return;
    await db.meal_logs.delete(meal.id);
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
        className="full-screen-sheet w-full max-w-[430px] bg-white border border-cream-200 rounded-t-3xl p-5 shadow-2xl max-h-[90dvh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-3">
          <div><h3 className="text-base font-bold text-ink">Edit Meal</h3><time dateTime={meal.logged_at} className="text-xs text-ink-mute">Logged {formatMealTime(meal.logged_at)}</time></div>
          <button onClick={onClose} className="p-1 text-ink-mute hover:text-ink">
            <X size={18} />
          </button>
        </div>

        <div className="mb-3 rounded-2xl bg-cream-100 p-3 text-[11px] text-ink-mute break-words">
          <p className="font-bold text-ink">{meal.ai_model ? `AI estimate · ${meal.ai_model}` : meal.was_cached ? 'Saved meal' : 'Meal details'}</p>
          <p>Check identified foods and portions. Photos cannot reliably measure cooking oil, hidden ingredients, or exact weight.</p>
        </div>
        {/* Photo Attachment & Compression */}
        <div className="flex items-center gap-3 mb-3 p-3 bg-cream-100 rounded-2xl border border-cream-200">
          <div className="w-14 h-14 rounded-xl overflow-hidden bg-white border border-cream-200 flex-none flex items-center justify-center">
            <img src={photoUrl} alt="Meal preview" className="w-full h-full object-cover" />
          </div>
          <div className="flex-1">
            <span className="text-xs font-bold text-ink block mb-1">Meal Photo</span>
            <div className="flex items-center gap-2">
              <label className="relative overflow-hidden inline-flex items-center gap-1 text-xs font-bold text-white bg-coral px-2.5 py-1 rounded-lg cursor-pointer">
                <Camera size={13} />
                <span>{isCompressing ? '...' : 'Camera'}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoUpload}
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>
              <label className="relative overflow-hidden inline-flex items-center gap-1 text-xs font-bold text-ink bg-white border border-cream-200 px-2.5 py-1 rounded-lg cursor-pointer">
                <Upload size={13} className="text-coral" />
                <span>Gallery</span>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Meal Type */}
        <div className="flex gap-1.5 mb-3">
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

        <div className="space-y-3 mb-4">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-bold uppercase text-ink-mute block mb-1">
                Meal Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-cream-100 border border-cream-200 rounded-xl px-3 py-2 text-xs text-ink font-semibold focus:border-coral focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-ink-mute block mb-1">
                Quantity / Serving
              </label>
              <input
                value={quantity}
                type="number" min="0.1" step="any" inputMode="decimal"
                onChange={(e) => setQuantity(e.target.value)}
                onBlur={() => applyPortionMultiplier(Number(quantity))}
                className="w-full bg-cream-100 border border-cream-200 rounded-xl px-3 py-2 text-xs text-ink font-semibold focus:border-coral focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase text-ink-mute block mb-1">
              Calories (kcal)
            </label>
            <input
              type="number"
              value={calories}
              onChange={(e) => setCalories(e.target.value)}
              className="w-full bg-cream-100 border border-cream-200 rounded-xl px-3 py-2 text-sm text-ink font-mono font-bold focus:border-coral focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] font-bold uppercase text-ink-mute block mb-1">
                Protein (g)
              </label>
              <input
                type="number"
                value={protein}
                onChange={(e) => setProtein(e.target.value)}
                className="w-full bg-cream-100 border border-cream-200 rounded-xl px-2 py-2 text-xs text-ink font-mono font-bold focus:border-coral focus:outline-none text-center"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-ink-mute block mb-1">
                Carbs (g)
              </label>
              <input
                type="number"
                value={carbs}
                onChange={(e) => setCarbs(e.target.value)}
                className="w-full bg-cream-100 border border-cream-200 rounded-xl px-2 py-2 text-xs text-ink font-mono font-bold focus:border-coral focus:outline-none text-center"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-ink-mute block mb-1">
                Fats (g)
              </label>
              <input
                type="number"
                value={fat}
                onChange={(e) => setFat(e.target.value)}
                className="w-full bg-cream-100 border border-cream-200 rounded-xl px-2 py-2 text-xs text-ink font-mono font-bold focus:border-coral focus:outline-none text-center"
              />
            </div>
          </div>

          {/* Quick Portion Scaler */}
          <div>
            <label className="text-[10px] font-bold uppercase text-ink-mute block mb-1">
              Scale Portion
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {[0.5, 1, 1.5, 2].map((factor) => (
                <button
                  key={factor}
                  type="button"
                  onClick={() => applyPortionMultiplier(factor)}
                  className="py-1.5 bg-cream-100 hover:bg-coral-light border border-cream-200 rounded-xl text-[11px] font-mono font-bold text-ink"
                >
                  {factor}x
                </button>
              ))}
            </div>
          </div>

          {/* Per-Item Breakdown Removal */}
          {items.length > 0 && (
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-ink-mute block">
                Detected Items (Tap X to subtract)
              </label>
              <div className="space-y-1.5">
                {items.map((it, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 text-xs bg-cream-100 border border-cream-200 px-3 py-2 rounded-xl text-ink"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {it.name} <span className="text-ink-mute font-normal">· {it.quantity}</span>
                      </p>
                      <p className="text-xs text-ink-mute font-mono mt-0.5">
                        {it.calories} kcal · P {it.protein_g}g · C {it.carbs_g}g · F {it.fat_g}g
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemovePlateItem(idx)}
                      className="text-rose font-bold px-2 py-1 rounded-lg hover:bg-rose-light shrink-0 text-sm"
                      aria-label={`Remove ${it.name}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <button
            onClick={handleDelete}
            className="px-3.5 py-3 bg-rose-light text-rose font-bold rounded-2xl text-xs flex items-center justify-center"
            title="Delete meal"
          >
            <Trash2 size={16} />
          </button>
          <button
            onClick={handleSave}
            className="flex-1 py-3 bg-coral hover:bg-coral-hover text-white font-bold rounded-2xl text-xs flex items-center justify-center gap-1.5 transition-all shadow-card"
          >
            <Check size={16} />
            <span>Save & Update Cache</span>
          </button>
        </div>
      </div>
    </div>
  );
};
