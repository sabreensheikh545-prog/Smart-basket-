import React, { useMemo, useState } from 'react';
import { saveStoreBannerFirestore } from '../services/firestoreService';
import {
  PromoBannerItem,
  StoreBannerSettings,
  normalizePromoBanners,
} from '../types';

interface AdminBannersPanelProps {
  storeBanner: StoreBannerSettings | null;
  isMasterAdmin: boolean;
  masterAdminEmail: string;
  onBannersSaved: (nextBanner: StoreBannerSettings | null) => void;
  onToast: (text: string, type?: 'success' | 'error' | 'info') => void;
}

const BANNER_PRESETS: {
  label: string;
  title: string;
  subtitle: string;
  badge: string;
}[] = [
  {
    label: 'Local Express Delivery',
    title: 'Local Express Delivery · Fresh Deals Daily',
    subtitle: 'Same-day doorstep delivery across your city & local delivery zones with Cash on Delivery & UPI',
    badge: 'FAST DELIVERY',
  },
  {
    label: 'Festive Super Saver',
    title: 'Festive Super Saver Sale Live Now',
    subtitle: 'Extra savings on groceries, electronics & fashion from verified local sellers',
    badge: 'FESTIVE OFFER',
  },
  {
    label: 'Smart Basket Plus',
    title: 'Unlock Smart Basket Plus Rewards',
    subtitle: 'Earn Smart Coins on referrals and unlock VIP benefits after 3 delivered orders',
    badge: 'REWARDS',
  },
];

function compressBannerImage(file: File, maxDimension = 1000, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file.'));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width || maxDimension;
        const srcH = img.naturalHeight || img.height || maxDimension;
        const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Unable to process image in this browser.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to compress banner image.'));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image file.'));
    };
    img.src = objectUrl;
  });
}

export const AdminBannersPanel: React.FC<AdminBannersPanelProps> = ({
  storeBanner,
  isMasterAdmin,
  masterAdminEmail,
  onBannersSaved,
  onToast,
}) => {
  const banners = useMemo(
    () =>
      storeBanner
        ? normalizePromoBanners(storeBanner.banners, {
            title: storeBanner.title,
            subtitle: storeBanner.subtitle,
            imageUrl: storeBanner.imageUrl,
            active: storeBanner.active,
            updatedAt: storeBanner.updatedAt,
          })
        : [],
    [storeBanner]
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [badge, setBadge] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const activeCount = banners.filter((b) => b.active).length;

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setSubtitle('');
    setBadge('');
    setImageUrl('');
    setIsActive(true);
    setPreviewError(false);
  };

  const persistBannersList = async (nextList: PromoBannerItem[]) => {
    setSaving(true);
    try {
      const res = await saveStoreBannerFirestore(
        nextList.length > 0 ? { banners: nextList } : null
      );
      if (res.success) {
        onBannersSaved(res.banner);
        onToast(res.message, 'success');
        return true;
      }
      onToast(res.message, 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const compressed = await compressBannerImage(file, 1000, 0.78);
      setPreviewError(false);
      setImageUrl(compressed);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to process image.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMasterAdmin) {
      onToast(`Only Master Admin (${masterAdminEmail}) can manage Home banners.`, 'error');
      return;
    }
    const cleanTitle = title.trim();
    const cleanSubtitle = subtitle.trim();
    const cleanBadge = badge.trim();
    const cleanImg = imageUrl.trim();
    if (!cleanTitle && !cleanImg) {
      onToast('Add at least a Banner Title or Banner Image before saving.', 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    let nextList: PromoBannerItem[];
    if (editingId) {
      nextList = banners.map((b) =>
        b.id === editingId
          ? {
              ...b,
              title: cleanTitle,
              subtitle: cleanSubtitle || undefined,
              badge: cleanBadge || undefined,
              imageUrl: cleanImg,
              active: isActive,
            }
          : b
      );
    } else {
      const newBanner: PromoBannerItem = {
        id: `banner_${Date.now()}`,
        title: cleanTitle,
        subtitle: cleanSubtitle || undefined,
        badge: cleanBadge || undefined,
        imageUrl: cleanImg,
        active: isActive,
        createdAt: nowIso,
      };
      nextList = [newBanner, ...banners];
    }

    const ok = await persistBannersList(nextList);
    if (ok) {
      resetForm();
    }
  };

  const handleToggleBanner = async (banner: PromoBannerItem) => {
    if (!isMasterAdmin) {
      onToast(`Only Master Admin (${masterAdminEmail}) can toggle Home banners.`, 'error');
      return;
    }
    setBusyId(banner.id);
    try {
      const nextList = banners.map((b) =>
        b.id === banner.id ? { ...b, active: !b.active } : b
      );
      await persistBannersList(nextList);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteBanner = async (bannerId: string) => {
    if (!isMasterAdmin) {
      onToast(`Only Master Admin (${masterAdminEmail}) can delete Home banners.`, 'error');
      return;
    }
    setBusyId(bannerId);
    try {
      const nextList = banners.filter((b) => b.id !== bannerId);
      const ok = await persistBannersList(nextList);
      if (ok && editingId === bannerId) {
        resetForm();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleStartEdit = (banner: PromoBannerItem) => {
    setEditingId(banner.id);
    setTitle(banner.title);
    setSubtitle(banner.subtitle || '');
    setBadge(banner.badge || '');
    setImageUrl(banner.imageUrl || '');
    setIsActive(banner.active);
    setPreviewError(false);
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <i className="fa-solid fa-images text-[#2874F0]"></i>
            <span>Promotional Home Banners</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Add multiple promotional Home Screen banners and toggle each live or hidden in Firestore (<span className="font-mono">settings/banner</span>).
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold px-2.5 py-1 rounded-lg border ${
            activeCount > 0
              ? 'bg-emerald-50 border-emerald-200 text-[#2E7D32]'
              : 'bg-slate-100 border-slate-200 text-slate-600'
          }`}
        >
          <i className={`fa-solid ${activeCount > 0 ? 'fa-circle-check' : 'fa-eye-slash'} text-[10px]`}></i>
          <span>
            {activeCount} Live / {banners.length} Saved
          </span>
        </span>
      </div>

      {!isMasterAdmin && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 font-semibold flex items-center gap-2">
          <i className="fa-solid fa-lock text-amber-600"></i>
          <span>Homepage banner publishing &amp; toggles are locked to Master Admin ({masterAdminEmail}).</span>
        </div>
      )}

      {/* Quick Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
          Quick Presets:
        </span>
        {BANNER_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            disabled={!isMasterAdmin}
            onClick={() => {
              setTitle(preset.title);
              setSubtitle(preset.subtitle);
              setBadge(preset.badge);
              setIsActive(true);
              setPreviewError(false);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-xs font-semibold text-slate-700 hover:text-[#2874F0] disabled:opacity-50 transition"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Add / Edit Banner Form */}
      <form onSubmit={handleSubmit} className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
            {editingId ? 'Edit Selected Banner' : 'Add New Home Banner'}
          </p>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-bold text-slate-500 hover:text-slate-900"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-8">
            <label className="block text-xs font-bold text-slate-700 mb-1">Banner Headline *</label>
            <input
              type="text"
              maxLength={90}
              disabled={!isMasterAdmin}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Local Super Saver Sale — Up to 40% OFF"
              className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none disabled:opacity-60"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-bold text-slate-700 mb-1">Offer Tag (optional)</label>
            <input
              type="text"
              maxLength={24}
              disabled={!isMasterAdmin}
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
              placeholder="e.g. LIMITED OFFER"
              className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none disabled:opacity-60"
            />
          </div>
          <div className="md:col-span-12">
            <label className="block text-xs font-bold text-slate-700 mb-1">Subtitle (optional)</label>
            <input
              type="text"
              maxLength={160}
              disabled={!isMasterAdmin}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Short offer message displayed under the headline"
              className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none disabled:opacity-60"
            />
          </div>
          <div className="md:col-span-12">
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-slate-700">Banner Image URL (optional)</label>
              <label
                className={`text-[11px] font-bold text-[#2874F0] hover:underline ${
                  !isMasterAdmin ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <i className="fa-solid fa-upload mr-1"></i>
                {uploading ? 'Compressing...' : 'Upload Image'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  disabled={!isMasterAdmin || uploading}
                  className="hidden"
                />
              </label>
            </div>
            <input
              type="text"
              disabled={!isMasterAdmin}
              value={imageUrl}
              onChange={(e) => {
                setPreviewError(false);
                setImageUrl(e.target.value);
              }}
              placeholder="https://example.com/banner.jpg (or leave blank for blue gradient banner)"
              className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 focus:border-[#2874F0] focus:outline-none disabled:opacity-60"
            />
          </div>
        </div>

        {/* Live Preview */}
        {(title.trim() || imageUrl.trim()) && (
          <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
            {imageUrl.trim() && !previewError ? (
              <div className="relative aspect-[21/6] max-h-[160px] bg-slate-200">
                <img
                  src={imageUrl.trim()}
                  alt={title || 'Banner preview'}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewError(true)}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex flex-col justify-end p-3.5">
                  {badge.trim() && (
                    <span className="w-fit mb-1 px-2 py-0.5 rounded bg-[#FFE500] text-[#0F172A] text-[10px] font-extrabold uppercase">
                      {badge.trim()}
                    </span>
                  )}
                  {title.trim() && (
                    <p className="text-sm font-extrabold text-white leading-tight">{title.trim()}</p>
                  )}
                  {subtitle.trim() && (
                    <p className="text-[11px] text-white/90 line-clamp-1 mt-0.5">{subtitle.trim()}</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 bg-gradient-to-r from-[#1D5FD1] to-[#2874F0] text-white space-y-1">
                {previewError && imageUrl.trim() && (
                  <p className="text-[10px] font-bold text-[#FFE500]">
                    Image URL could not be loaded — clean gradient banner shown instead
                  </p>
                )}
                {badge.trim() && (
                  <span className="inline-block px-2 py-0.5 rounded bg-[#FFE500] text-[#0F172A] text-[10px] font-extrabold uppercase">
                    {badge.trim()}
                  </span>
                )}
                <p className="text-sm font-extrabold">{title.trim() || 'Smart Basket Promo Banner'}</p>
                {subtitle.trim() && <p className="text-xs text-blue-100">{subtitle.trim()}</p>}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              disabled={!isMasterAdmin}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-4 h-4 accent-[#2874F0] rounded"
            />
            <span>Show live on Home Screen immediately</span>
          </label>
          <button
            type="submit"
            disabled={!isMasterAdmin || saving || uploading || (!title.trim() && !imageUrl.trim())}
            className="h-10 px-5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] disabled:opacity-50 text-white text-xs font-extrabold transition inline-flex items-center gap-1.5"
          >
            <i className={`fa-solid ${editingId ? 'fa-floppy-disk' : 'fa-plus'}`}></i>
            <span>
              {saving
                ? 'Syncing...'
                : editingId
                ? 'Update Home Banner'
                : 'Add Promotional Banner'}
            </span>
          </button>
        </div>
      </form>

      {/* Active & Saved Banners List with Instant Toggle */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Saved Home Banners ({banners.length})
          </h4>
          {banners.length > 1 && (
            <span className="text-[11px] text-slate-400">
              Active banners rotate cleanly on Home Screen
            </span>
          )}
        </div>

        {banners.length === 0 ? (
          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
            No promotional banners added yet. Home Screen stays clean until you add and enable a banner above.
          </div>
        ) : (
          <div className="space-y-2.5">
            {banners.map((b) => {
              const isBusy = busyId === b.id || saving;
              return (
                <div
                  key={b.id}
                  className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                    b.active
                      ? 'bg-white border-emerald-200'
                      : 'bg-slate-50/70 border-slate-200 opacity-80'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {b.imageUrl ? (
                      <img
                        src={b.imageUrl}
                        alt={b.title || 'Banner'}
                        referrerPolicy="no-referrer"
                        className="w-20 h-12 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100"
                      />
                    ) : (
                      <div className="w-20 h-12 rounded-lg bg-gradient-to-r from-[#1D5FD1] to-[#2874F0] text-white flex items-center justify-center shrink-0">
                        <i className="fa-solid fa-bullhorn text-sm text-[#FFE500]"></i>
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                            b.active
                              ? 'bg-emerald-100 text-[#2E7D32]'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {b.active ? 'Live' : 'Hidden'}
                        </span>
                        {b.badge && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold uppercase">
                            {b.badge}
                          </span>
                        )}
                        <p className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                          {b.title || 'Image Banner'}
                        </p>
                      </div>
                      {b.subtitle && (
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">{b.subtitle}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!isMasterAdmin || isBusy}
                      onClick={() => void handleToggleBanner(b)}
                      className={`h-8 px-3 rounded-lg text-xs font-extrabold transition inline-flex items-center gap-1.5 disabled:opacity-50 ${
                        b.active
                          ? 'bg-emerald-50 border border-emerald-200 text-[#2E7D32] hover:bg-emerald-100'
                          : 'bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <i className={`fa-solid ${b.active ? 'fa-toggle-on text-sm' : 'fa-toggle-off text-sm'}`}></i>
                      <span>{b.active ? 'Active' : 'Off'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!isMasterAdmin || isBusy}
                      onClick={() => handleStartEdit(b)}
                      className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center disabled:opacity-50"
                      title="Edit banner"
                    >
                      <i className="fa-solid fa-pen text-[11px]"></i>
                    </button>
                    <button
                      type="button"
                      disabled={!isMasterAdmin || isBusy}
                      onClick={() => void handleDeleteBanner(b.id)}
                      className="h-8 w-8 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center disabled:opacity-50"
                      title="Delete banner"
                    >
                      <i className="fa-solid fa-trash text-[11px]"></i>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
