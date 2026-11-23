import React, { useEffect, useRef, useState } from 'react';
import { Order, Product, ProductReview } from '../types';
import { AppLanguage, t } from '../utils/i18n';

interface Props {
  open: boolean;
  product: Product | null;
  order: Order | null;
  existingReview?: ProductReview | null;
  lang?: AppLanguage;
  onClose: () => void;
  onSubmit: (payload: {
    rating: number;
    title: string;
    comment: string;
    photoUrl?: string;
  }) => Promise<void>;
}

const STAR_LABELS_EN: Record<number, string> = {
  1: 'Very Bad',
  2: 'Below Average',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

const STAR_LABELS_HI: Record<number, string> = {
  1: 'बहुत खराब',
  2: 'औसत से कम',
  3: 'अच्छा',
  4: 'बहुत अच्छा',
  5: 'उत्कृष्ट',
};

async function compressReviewPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 640;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.72);
        resolve(compressed);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const VerifiedReviewModal: React.FC<Props> = ({
  open,
  product,
  order,
  existingReview,
  lang = 'en',
  onClose,
  onSubmit,
}) => {
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setRating(existingReview?.rating || 5);
    setTitle(existingReview?.title || '');
    setComment(existingReview?.comment || '');
    setPhotoUrl(existingReview?.photoUrl || '');
    setUploadingPhoto(false);
    setError('');
    setSubmitting(false);
  }, [open, existingReview]);

  if (!open || !product || !order) return null;

  const starLabels = lang === 'hi' ? STAR_LABELS_HI : STAR_LABELS_EN;

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(
        lang === 'hi'
          ? 'कृपया एक मान्य इमेज फ़ाइल (JPG/PNG/WebP) चुनें।'
          : 'Please select a valid image file (JPG/PNG/WebP).'
      );
      return;
    }
    setError('');
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressReviewPhoto(file);
      if (dataUrl.length > 220000) {
        setError(
          lang === 'hi'
            ? 'फ़ोटो का साइज़ बहुत बड़ा है। कृपया छोटी इमेज चुनें।'
            : 'Photo is too large after compression. Please choose a smaller image.'
        );
      } else {
        setPhotoUrl(dataUrl);
      }
    } catch {
      setError(
        lang === 'hi'
          ? 'इमेज प्रोसेस नहीं हो सकी। कृपया फिर से प्रयास करें।'
          : 'Could not process image. Please try another photo.'
      );
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (comment.trim().length < 5) {
      setError(
        lang === 'hi'
          ? 'कृपया अपने अनुभव के बारे में कम से कम 5 अक्षर लिखें।'
          : 'Please write at least 5 characters about your experience.'
      );
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        rating,
        title: title.trim(),
        comment: comment.trim(),
        photoUrl: photoUrl || undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-[#2874F0] text-white flex items-center justify-between sticky top-0 z-10">
          <div>
            <h2 className="text-base font-extrabold">
              {existingReview
                ? lang === 'hi'
                  ? 'अपनी सत्यापित समीक्षा संपादित करें'
                  : 'Edit Your Verified Review'
                : lang === 'hi'
                ? 'प्रोडक्ट को रेट और रिव्यू करें'
                : 'Rate & Review Product'}
            </h2>
            <p className="text-[11px] text-blue-100 mt-0.5 flex items-center gap-1.5">
              <i className="fa-solid fa-circle-check text-[#FFE500]"></i>
              <span>
                {t(lang, 'verifiedBuyer')} · {lang === 'hi' ? 'ऑर्डर' : 'Order'} #{order.id}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <img
              src={product.image}
              alt={product.name}
              className="w-12 h-12 rounded-md object-cover bg-white border border-slate-200 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 line-clamp-2">{product.name}</p>
              <p className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                {lang === 'hi' ? `डिलीवर ऑर्डर #${order.id}` : `Delivered Order #${order.id}`}
              </p>
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">
              {lang === 'hi' ? 'आपकी रेटिंग:' : 'Your Rating:'}{' '}
              <span className="text-[#2874F0]">
                {rating}/5 — {starLabels[rating]}
              </span>
            </label>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  className={`w-11 h-11 rounded-lg border text-lg flex items-center justify-center transition ${
                    star <= rating
                      ? 'bg-amber-50 border-amber-300 text-amber-500'
                      : 'bg-slate-50 border-slate-200 text-slate-300 hover:text-amber-400'
                  }`}
                  aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                >
                  <i className="fa-solid fa-star"></i>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {lang === 'hi' ? 'समीक्षा शीर्षक' : 'Review Headline'}{' '}
              <span className="text-slate-400 font-normal">
                ({lang === 'hi' ? 'वैकल्पिक' : 'optional'})
              </span>
            </label>
            <input
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                lang === 'hi'
                  ? 'जैसे: असली क्वालिटी और तेज़ डिलीवरी'
                  : 'e.g. Genuine quality & fast delivery'
              }
              className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {lang === 'hi' ? 'अपनी समीक्षा लिखें *' : 'Write your review *'}
            </label>
            <textarea
              rows={3}
              required
              maxLength={500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                lang === 'hi'
                  ? 'प्रोडक्ट क्वालिटी, पैकेजिंग और डिलीवरी अनुभव साझा करें...'
                  : 'Share product quality, packaging, and delivery experience...'
              }
              className="w-full p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
            />
          </div>

          {/* Optional Customer Photo Upload */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              {lang === 'hi' ? 'प्रोडक्ट फ़ोटो जोड़ें' : 'Add Product Photo'}{' '}
              <span className="text-slate-400 font-normal">
                ({lang === 'hi' ? 'वैकल्पिक' : 'optional'})
              </span>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoSelect}
              className="hidden"
            />
            {photoUrl ? (
              <div className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                <img
                  src={photoUrl}
                  alt="Review attachment preview"
                  className="w-16 h-16 rounded-md object-cover border border-slate-200 bg-white shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-slate-800">
                    {lang === 'hi' ? 'फ़ोटो संलग्न है' : 'Photo attached'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'hi'
                      ? 'यह फ़ोटो आपकी सत्यापित समीक्षा के साथ दिखेगी'
                      : 'Will appear with your Verified Buyer review'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPhotoUrl('')}
                  className="px-2.5 h-8 rounded-md border border-rose-200 bg-white text-rose-600 text-[11px] font-bold hover:bg-rose-50 shrink-0"
                >
                  {lang === 'hi' ? 'हटाएं' : 'Remove'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-11 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-blue-50/40 hover:border-[#2874F0] text-xs font-bold text-slate-600 flex items-center justify-center gap-2 transition"
              >
                <i className="fa-solid fa-camera text-[#2874F0]"></i>
                <span>
                  {uploadingPhoto
                    ? lang === 'hi'
                      ? 'फ़ोटो प्रोसेस हो रही है...'
                      : 'Processing photo...'
                    : lang === 'hi'
                    ? 'गैलरी / कैमरा से फ़ोटो अपलोड करें'
                    : 'Upload photo from camera or gallery'}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 h-10 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting || uploadingPhoto}
              className="px-5 h-10 rounded-lg bg-[#FB641B] hover:bg-[#e55a14] text-white text-xs font-extrabold uppercase tracking-wide disabled:opacity-60 transition"
            >
              {submitting
                ? lang === 'hi'
                  ? 'सबमिट हो रहा...'
                  : 'Submitting...'
                : existingReview
                ? lang === 'hi'
                  ? 'समीक्षा अपडेट करें'
                  : 'Update Review'
                : lang === 'hi'
                ? 'समीक्षा सबमिट करें'
                : 'Submit Review'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
