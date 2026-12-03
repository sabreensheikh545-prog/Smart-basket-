import React, { useEffect, useMemo, useRef, useState } from 'react';
import { auth } from '../firebase';
import {
  checkDuplicateSellerApplicationFirestore,
  isValidShopImageSource,
  registerOrUpdateSellerFirestore,
} from '../services/firestoreService';
import { Category, SellerProfile, User, normalizeSellerStatus } from '../types';
import { isValidIndianMobile, isValidIndianPincodeFormat } from '../utils/indianKycValidation';

const DEFAULT_SELLER_CATEGORIES = [
  'Grocery',
  'Mobiles',
  'Fashion',
  'Electronics',
  'Home & Kitchen',
  'Beauty & Personal Care',
  'Appliances',
  'Books & Stationery',
  'Sports & Fitness',
  'Toys & Baby',
];

function compressImageToDataUrl(
  file: File,
  maxDimension = 480,
  quality = 0.76
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (JPG, PNG, or WebP).'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Image file is too large. Please choose an image under 10 MB.'));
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
        reject(err instanceof Error ? err : new Error('Failed to process image.'));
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

interface SellerRegistrationFormProps {
  currentUser: User;
  categories: Category[];
  existingRejectedProfile?: SellerProfile | null;
  onSubmitted: (seller: SellerProfile) => void;
  onCancelResubmit?: () => void;
  onBackToLanding?: () => void;
  onExitSeller: () => void;
  showLoader: (text?: string) => void;
  hideLoader: () => void;
}

export const SellerRegistrationForm: React.FC<SellerRegistrationFormProps> = ({
  currentUser,
  categories,
  existingRejectedProfile,
  onSubmitted,
  onCancelResubmit,
  onBackToLanding,
  onExitSeller,
  showLoader,
  hideLoader,
}) => {
  const isResubmitMode = Boolean(
    existingRejectedProfile && normalizeSellerStatus(existingRejectedProfile.status) === 'rejected'
  );
  const activeUid = currentUser.uid || auth.currentUser?.uid || String(currentUser.id);

  // Core Registration Fields
  const [fullName, setFullName] = useState(
    () => existingRejectedProfile?.ownerName || currentUser.name || ''
  );
  const [mobile, setMobile] = useState(() =>
    (existingRejectedProfile?.phone || currentUser.phone || '').replace(/\D/g, '').slice(-10)
  );
  const [whatsappNumber, setWhatsappNumber] = useState(() =>
    (existingRejectedProfile?.whatsappNumber || '').replace(/\D/g, '').slice(-10)
  );
  const [businessEmail, setBusinessEmail] = useState(
    () => existingRejectedProfile?.businessEmail || ''
  );
  const [shopName, setShopName] = useState(() => existingRejectedProfile?.storeName || '');
  const [shopAddress, setShopAddress] = useState(
    () => existingRejectedProfile?.pickupAddress || currentUser.address || ''
  );
  const [city, setCity] = useState(() => existingRejectedProfile?.city || '');
  const [pincode, setPincode] = useState(() => {
    const savedPin = existingRejectedProfile?.pickupPincode?.replace(/\D/g, '').slice(0, 6);
    if (savedPin && savedPin.length === 6) return savedPin;
    const addrPin = (currentUser.address || '').match(/\b[1-9]\d{5}\b/)?.[0];
    return addrPin || '';
  });
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() =>
    Array.isArray(existingRejectedProfile?.productCategories)
      ? existingRejectedProfile.productCategories
      : []
  );
  const [productDescription, setProductDescription] = useState(
    () => existingRejectedProfile?.productDescription || ''
  );

  // Shop Logo / Image (supports both direct URL and file upload with live preview)
  const initialLogo = existingRejectedProfile?.shopLogo || '';
  const initialIsDataUrl = initialLogo.startsWith('data:image/');
  const [logoMode, setLogoMode] = useState<'upload' | 'url'>(
    initialLogo && !initialIsDataUrl ? 'url' : 'upload'
  );
  const [logoUrlInput, setLogoUrlInput] = useState(
    initialLogo && !initialIsDataUrl ? initialLogo : ''
  );
  const [uploadedLogoDataUrl, setUploadedLogoDataUrl] = useState(
    initialIsDataUrl ? initialLogo : ''
  );
  const [uploadedLogoLabel, setUploadedLogoLabel] = useState(
    existingRejectedProfile?.shopLogoLabel || ''
  );
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoPreviewError, setLogoPreviewError] = useState(false);

  // Optional Business & Payout section
  const [showOptionalKyc, setShowOptionalKyc] = useState(
    Boolean(
      existingRejectedProfile?.gstOrPan ||
        existingRejectedProfile?.payoutAccount ||
        existingRejectedProfile?.idProofPhoto
    )
  );
  const [gstOrPan, setGstOrPan] = useState(() => existingRejectedProfile?.gstOrPan || '');
  const [payoutAccount, setPayoutAccount] = useState(
    () => existingRejectedProfile?.payoutAccount || ''
  );
  const [idProofPhoto, setIdProofPhoto] = useState(
    () => existingRejectedProfile?.idProofPhoto || ''
  );
  const [idProofLabel, setIdProofLabel] = useState(
    () => existingRejectedProfile?.idProofLabel || ''
  );
  const [idProofUploading, setIdProofUploading] = useState(false);

  // Live duplicate mobile verification state
  const [mobileCheck, setMobileCheck] = useState<{
    checking: boolean;
    duplicate: boolean;
    message?: string;
    checkedPhone?: string;
  }>({
    checking: false,
    duplicate: false,
  });
  const mobileCheckSeqRef = useRef(0);

  // Validation & submit state
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Combine default retail categories with live storefront categories (deduplicated)
  const categoryOptions = useMemo(() => {
    const merged: string[] = [...DEFAULT_SELLER_CATEGORIES];
    const lowerSet = new Set(merged.map((c) => c.toLowerCase()));
    categories.forEach((cat) => {
      const name = (cat.name || '').trim();
      if (name && !lowerSet.has(name.toLowerCase())) {
        lowerSet.add(name.toLowerCase());
        merged.push(name);
      }
    });
    return merged;
  }, [categories]);

  const activeShopLogo = logoMode === 'upload' ? uploadedLogoDataUrl : logoUrlInput.trim();

  // Live Firestore duplicate check whenever a valid 10-digit Indian mobile number is entered
  useEffect(() => {
    const digits = mobile.replace(/\D/g, '').slice(0, 10);
    if (!isValidIndianMobile(digits)) {
      setMobileCheck({ checking: false, duplicate: false });
      return;
    }

    const seq = ++mobileCheckSeqRef.current;
    setMobileCheck({ checking: true, duplicate: false });

    const timer = window.setTimeout(async () => {
      const result = await checkDuplicateSellerApplicationFirestore({
        uid: activeUid,
        email: currentUser.email,
        phone: digits,
        allowExistingOwnProfile: isResubmitMode,
      });
      if (mobileCheckSeqRef.current !== seq) return;
      if (result.duplicate && result.conflictType === 'phone') {
        setMobileCheck({
          checking: false,
          duplicate: true,
          message: result.message,
          checkedPhone: digits,
        });
      } else {
        setMobileCheck({
          checking: false,
          duplicate: false,
          checkedPhone: digits,
        });
      }
    }, 400);

    return () => window.clearTimeout(timer);
  }, [mobile, activeUid, currentUser.email, isResubmitMode]);

  const toggleCategory = (catName: string) => {
    setSelectedCategories((prev) =>
      prev.includes(catName) ? prev.filter((c) => c !== catName) : [...prev, catName]
    );
    setFieldErrors((prev) => {
      if (!prev.categories) return prev;
      const next = { ...prev };
      delete next.categories;
      return next;
    });
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError('');
    setLogoPreviewError(false);
    setLogoUploading(true);
    try {
      const compressed = await compressImageToDataUrl(file, 480, 0.76);
      setUploadedLogoDataUrl(compressed);
      setUploadedLogoLabel(file.name.slice(0, 64));
      setFieldErrors((prev) => {
        if (!prev.shopLogo) return prev;
        const next = { ...prev };
        delete next.shopLogo;
        return next;
      });
    } catch (err) {
      setFieldErrors((prev) => ({
        ...prev,
        shopLogo: err instanceof Error ? err.message : 'Unable to upload shop logo.',
      }));
    } finally {
      setLogoUploading(false);
    }
  };

  const handleIdProofChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIdProofUploading(true);
    try {
      const compressed = await compressImageToDataUrl(file, 720, 0.72);
      setIdProofPhoto(compressed);
      setIdProofLabel(file.name.slice(0, 64));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to process ID proof image.');
    } finally {
      setIdProofUploading(false);
    }
  };

  const validateAllFields = (): Record<string, string> => {
    const errors: Record<string, string> = {};
    const cleanName = fullName.trim();
    const cleanMobile = mobile.replace(/\D/g, '').slice(0, 10);
    const cleanWhatsapp = whatsappNumber.replace(/\D/g, '').slice(0, 10);
    const cleanBusinessEmail = businessEmail.trim().toLowerCase();
    const cleanShop = shopName.trim();
    const cleanAddress = shopAddress.trim();
    const cleanCity = city.trim();
    const cleanPin = pincode.replace(/\D/g, '').slice(0, 6);
    const cleanDesc = productDescription.trim();

    if (cleanName.length < 2) {
      errors.fullName = 'Enter your full name (at least 2 characters).';
    }
    if (!isValidIndianMobile(cleanMobile)) {
      errors.mobile = 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.';
    } else if (mobileCheck.duplicate) {
      errors.mobile =
        mobileCheck.message || 'This mobile number is already registered with another seller.';
    }
    if (cleanWhatsapp && !isValidIndianMobile(cleanWhatsapp)) {
      errors.whatsappNumber =
        'Enter a valid 10-digit Indian WhatsApp number starting with 6, 7, 8, or 9 (or leave blank).';
    }
    if (cleanBusinessEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanBusinessEmail)) {
      errors.businessEmail = 'Enter a valid business email address (or leave blank).';
    }
    if (cleanShop.length < 2) {
      errors.shopName = 'Enter your Shop or Business Name (at least 2 characters).';
    }
    if (cleanAddress.length < 5) {
      errors.shopAddress = 'Enter your complete shop address (building, street, landmark).';
    }
    if (cleanCity.length < 2) {
      errors.city = 'Enter your city name.';
    }
    if (!isValidIndianPincodeFormat(cleanPin)) {
      errors.pincode = 'Enter a valid 6-digit pincode (e.g., 100001).';
    }
    if (selectedCategories.length === 0) {
      errors.categories = 'Select at least one product category for your shop.';
    }
    if (cleanDesc.length < 15) {
      errors.productDescription =
        'Describe the products you plan to sell (at least 15 characters).';
    } else if (cleanDesc.length > 600) {
      errors.productDescription = 'Keep your product description under 600 characters.';
    }
    if (activeShopLogo) {
      if (!isValidShopImageSource(activeShopLogo)) {
        errors.shopLogo = 'Enter a valid https:// image URL or upload a JPG/PNG/WebP image file.';
      } else if (logoMode === 'url' && logoPreviewError) {
        errors.shopLogo =
          'This image URL could not be loaded. Check the URL or upload a file instead.';
      }
    }

    return errors;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || logoUploading || idProofUploading) return;

    setFormError('');
    const errors = validateAllFields();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError('Please fix the highlighted fields before submitting your application.');
      return;
    }

    const cleanMobile = mobile.replace(/\D/g, '').slice(0, 10);
    const cleanWhatsapp = whatsappNumber.replace(/\D/g, '').slice(0, 10);
    const cleanBusinessEmail = businessEmail.trim().toLowerCase();
    const cleanPin = pincode.replace(/\D/g, '').slice(0, 6);

    setSubmitting(true);
    showLoader('Checking duplicate records & generating your Application ID...');
    try {
      const res = await registerOrUpdateSellerFirestore({
        uid: activeUid,
        email: currentUser.email,
        businessEmail: cleanBusinessEmail,
        ownerName: fullName.trim(),
        phone: cleanMobile,
        whatsappNumber: cleanWhatsapp,
        storeName: shopName.trim(),
        pickupAddress: shopAddress.trim(),
        city: city.trim() || 'Local City',
        pickupPincode: cleanPin,
        productCategories: selectedCategories,
        productDescription: productDescription.trim(),
        shopLogo: activeShopLogo || undefined,
        shopLogoLabel: activeShopLogo
          ? logoMode === 'upload'
            ? uploadedLogoLabel || 'Uploaded Shop Logo'
            : 'Direct Image URL'
          : undefined,
        gstOrPan: gstOrPan.trim(),
        payoutAccount: payoutAccount.trim(),
        idProofPhoto: idProofPhoto || undefined,
        idProofLabel: idProofPhoto ? idProofLabel || 'Uploaded ID Proof' : undefined,
        isNewRegistration: !isResubmitMode,
      });

      if (res.success && res.seller) {
        onSubmitted({ ...res.seller, status: normalizeSellerStatus(res.seller.status) });
      } else if (res.existingSeller) {
        // Duplicate UID found in Firestore `sellers/{uid}` -> open existing live status tracker
        setFormError(res.message);
        onSubmitted({
          ...res.existingSeller,
          status: normalizeSellerStatus(res.existingSeller.status),
        });
      } else {
        setFormError(res.message);
      }
    } finally {
      hideLoader();
      setSubmitting(false);
    }
  };

  const cleanMobileDigits = mobile.replace(/\D/g, '').slice(0, 10);
  const mobileValidFormat = isValidIndianMobile(cleanMobileDigits);

  return (
    <div className="min-h-screen bg-[#F1F3F6] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#2874F0] text-white shadow-sm pt-safe">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-lg font-extrabold italic tracking-tight whitespace-nowrap shrink-0">
              Smart <span className="text-[#FFE500]">Basket</span>
            </span>
            <span className="hidden sm:inline text-xs text-blue-100 whitespace-nowrap truncate">
              Sell on Smart Basket · Your City &amp; Local Delivery Zones
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isResubmitMode && onCancelResubmit ? (
              <button
                type="button"
                onClick={onCancelResubmit}
                className="min-h-[40px] px-3.5 py-2 rounded-lg bg-white/15 text-white text-xs font-semibold hover:bg-white/25 transition whitespace-nowrap shrink-0"
              >
                Back to Status
              </button>
            ) : !isResubmitMode && onBackToLanding ? (
              <button
                type="button"
                onClick={onBackToLanding}
                className="min-h-[40px] px-3.5 py-2 rounded-lg bg-white/15 text-white text-xs font-semibold hover:bg-white/25 transition whitespace-nowrap shrink-0"
              >
                Overview
              </button>
            ) : null}
            <button
              type="button"
              onClick={onExitSeller}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-white text-[#2874F0] text-xs font-bold hover:bg-blue-50 transition whitespace-nowrap shrink-0"
            >
              <i className="fa-solid fa-arrow-left mr-1.5"></i>
              Storefront
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Container */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 pt-6 lg:pt-8 pb-safe-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Mobile-First Form Column */}
          <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="bg-gradient-to-r from-[#1854C6] to-[#2874F0] px-5 sm:px-6 py-5 text-white">
              <p className="text-xs font-medium text-blue-100">
                Smart Basket Seller Partner Program · Your City &amp; Local Delivery Zones
              </p>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight mt-1">
                {isResubmitMode
                  ? 'Update & Resubmit Store Application'
                  : 'Register Your Store'}
              </h1>
              <p className="text-xs sm:text-sm text-blue-100/95 mt-1.5 leading-relaxed">
                Signed in as <strong className="text-white">{currentUser.email}</strong>. Submit
                your shop details to generate your unique Application ID (<span className="font-mono">SB-APP-XXXXXX</span>) for Master Admin approval.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="p-5 sm:p-6 space-y-6">
              {isResubmitMode && existingRejectedProfile?.rejectionReason && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-900 space-y-1">
                  <p className="font-bold text-rose-800">
                    Previous Application Feedback from Master Admin
                  </p>
                  <p className="leading-relaxed">{existingRejectedProfile.rejectionReason}</p>
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs font-medium text-rose-800 flex items-start gap-2.5"
                >
                  <i className="fa-solid fa-circle-exclamation text-rose-600 mt-0.5 shrink-0"></i>
                  <span>{formError}</span>
                </div>
              )}

              {/* Section 1: Owner & Contact Details */}
              <section className="space-y-4">
                <div className="border-b border-slate-100 pb-2">
                  <h2 className="text-sm font-bold text-slate-900">1. Owner &amp; Contact Details</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    One application per user account and 10-digit mobile number.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="seller-full-name"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Full Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="seller-full-name"
                      type="text"
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (fieldErrors.fullName) {
                          setFieldErrors((p) => ({ ...p, fullName: '' }));
                        }
                      }}
                      placeholder="e.g. Rajesh Sharma"
                      maxLength={100}
                      className={`w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 border text-sm text-slate-900 focus:bg-white focus:outline-none transition ${
                        fieldErrors.fullName
                          ? 'border-rose-400 focus:border-rose-500'
                          : 'border-slate-300 focus:border-[#2874F0]'
                      }`}
                    />
                    {fieldErrors.fullName && (
                      <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.fullName}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="seller-mobile"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      10-Digit Mobile Number <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative flex items-center">
                      <span className="absolute left-3.5 text-sm font-semibold text-slate-500 select-none">
                        +91
                      </span>
                      <input
                        id="seller-mobile"
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        value={mobile}
                        onChange={(e) => {
                          setMobile(e.target.value.replace(/\D/g, '').slice(0, 10));
                          if (fieldErrors.mobile) {
                            setFieldErrors((p) => ({ ...p, mobile: '' }));
                          }
                        }}
                        placeholder="9876543210"
                        className={`w-full min-h-[44px] pl-12 pr-3.5 rounded-xl bg-slate-50 border text-sm font-mono tabular-nums text-slate-900 focus:bg-white focus:outline-none transition ${
                          fieldErrors.mobile || mobileCheck.duplicate
                            ? 'border-rose-400 focus:border-rose-500'
                            : mobileValidFormat && !mobileCheck.checking && !mobileCheck.duplicate
                            ? 'border-emerald-400 focus:border-emerald-500'
                            : 'border-slate-300 focus:border-[#2874F0]'
                        }`}
                      />
                    </div>
                    {fieldErrors.mobile ? (
                      <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.mobile}</p>
                    ) : mobileCheck.checking ? (
                      <p className="mt-1 text-xs text-slate-500">
                        Checking Firestore for duplicate mobile numbers...
                      </p>
                    ) : mobileCheck.duplicate ? (
                      <p className="mt-1 text-xs text-rose-600 font-medium">
                        {mobileCheck.message}
                      </p>
                    ) : mobileValidFormat && mobileCheck.checkedPhone === cleanMobileDigits ? (
                      <p className="mt-1 text-xs text-emerald-700 font-medium">
                        Mobile number verified and available.
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">
                        Starts with 6, 7, 8, or 9 · Checked for duplicates
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="seller-whatsapp"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        WhatsApp Number <span className="text-slate-400 font-normal">(Optional)</span>
                      </label>
                      {mobileValidFormat && whatsappNumber !== cleanMobileDigits && (
                        <button
                          type="button"
                          onClick={() => {
                            setWhatsappNumber(cleanMobileDigits);
                            if (fieldErrors.whatsappNumber) {
                              setFieldErrors((p) => ({ ...p, whatsappNumber: '' }));
                            }
                          }}
                          className="text-[11px] font-semibold text-[#2874F0] hover:underline whitespace-nowrap"
                        >
                          Same as Mobile
                        </button>
                      )}
                    </div>
                    <div className="relative flex items-center">
                      <span className="absolute left-3.5 text-sm font-semibold text-slate-500 select-none">
                        +91
                      </span>
                      <input
                        id="seller-whatsapp"
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        value={whatsappNumber}
                        onChange={(e) => {
                          setWhatsappNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
                          if (fieldErrors.whatsappNumber) {
                            setFieldErrors((p) => ({ ...p, whatsappNumber: '' }));
                          }
                        }}
                        placeholder="9876543210"
                        className={`w-full min-h-[44px] pl-12 pr-3.5 rounded-xl bg-slate-50 border text-sm font-mono tabular-nums text-slate-900 focus:bg-white focus:outline-none transition ${
                          fieldErrors.whatsappNumber
                            ? 'border-rose-400 focus:border-rose-500'
                            : 'border-slate-300 focus:border-[#2874F0]'
                        }`}
                      />
                    </div>
                    {fieldErrors.whatsappNumber ? (
                      <p className="mt-1 text-xs text-rose-600 font-medium">
                        {fieldErrors.whatsappNumber}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">
                        For order &amp; approval alerts on WhatsApp
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="seller-business-email"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Business Email <span className="text-slate-400 font-normal">(Optional)</span>
                    </label>
                    <input
                      id="seller-business-email"
                      type="email"
                      value={businessEmail}
                      onChange={(e) => {
                        setBusinessEmail(e.target.value);
                        if (fieldErrors.businessEmail) {
                          setFieldErrors((p) => ({ ...p, businessEmail: '' }));
                        }
                      }}
                      placeholder="e.g. orders@sharmamart.in"
                      maxLength={200}
                      className={`w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 border text-sm text-slate-900 focus:bg-white focus:outline-none transition ${
                        fieldErrors.businessEmail
                          ? 'border-rose-400 focus:border-rose-500'
                          : 'border-slate-300 focus:border-[#2874F0]'
                      }`}
                    />
                    {fieldErrors.businessEmail ? (
                      <p className="mt-1 text-xs text-rose-600 font-medium">
                        {fieldErrors.businessEmail}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">
                        Leave blank to use {currentUser.email}
                      </p>
                    )}
                  </div>
                </div>
              </section>

              {/* Section 2: Shop & Location Details */}
              <section className="space-y-4">
                <div className="border-b border-slate-100 pb-2">
                  <h2 className="text-sm font-bold text-slate-900">2. Shop &amp; Location Details</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Enter your store pickup address, city, and local delivery zone pincode.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="seller-shop-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Shop Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="seller-shop-name"
                    type="text"
                    value={shopName}
                    onChange={(e) => {
                      setShopName(e.target.value);
                      if (fieldErrors.shopName) {
                        setFieldErrors((p) => ({ ...p, shopName: '' }));
                      }
                    }}
                    placeholder="e.g. Sharma Super Mart & Electronics"
                    maxLength={120}
                    className={`w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 border text-sm text-slate-900 focus:bg-white focus:outline-none transition ${
                      fieldErrors.shopName
                        ? 'border-rose-400 focus:border-rose-500'
                        : 'border-slate-300 focus:border-[#2874F0]'
                    }`}
                  />
                  {fieldErrors.shopName && (
                    <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.shopName}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="seller-shop-address"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Shop Address <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    id="seller-shop-address"
                    rows={2}
                    value={shopAddress}
                    onChange={(e) => {
                      setShopAddress(e.target.value);
                      if (fieldErrors.shopAddress) {
                        setFieldErrors((p) => ({ ...p, shopAddress: '' }));
                      }
                    }}
                    placeholder="Shop No., Street / Market, City/Local store address"
                    maxLength={400}
                    className={`w-full p-3.5 rounded-xl bg-slate-50 border text-sm text-slate-900 focus:bg-white focus:outline-none transition ${
                      fieldErrors.shopAddress
                        ? 'border-rose-400 focus:border-rose-500'
                        : 'border-slate-300 focus:border-[#2874F0]'
                    }`}
                  />
                  {fieldErrors.shopAddress && (
                    <p className="mt-1 text-xs text-rose-600 font-medium">
                      {fieldErrors.shopAddress}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="seller-city"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      City <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="seller-city"
                      type="text"
                      value={city}
                      onChange={(e) => {
                        setCity(e.target.value);
                        if (fieldErrors.city) {
                          setFieldErrors((p) => ({ ...p, city: '' }));
                        }
                      }}
                      placeholder="e.g., Your City"
                      maxLength={80}
                      className={`w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 border text-sm text-slate-900 focus:bg-white focus:outline-none transition ${
                        fieldErrors.city
                          ? 'border-rose-400 focus:border-rose-500'
                          : 'border-slate-300 focus:border-[#2874F0]'
                      }`}
                    />
                    {fieldErrors.city && (
                      <p className="mt-1 text-xs text-rose-600 font-medium">{fieldErrors.city}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="seller-pincode"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      6-Digit Pincode <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="seller-pincode"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={pincode}
                      onChange={(e) => {
                        setPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        if (fieldErrors.pincode) {
                          setFieldErrors((p) => ({ ...p, pincode: '' }));
                        }
                      }}
                      placeholder="e.g., 100001"
                      className={`w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 border text-sm font-mono tabular-nums text-slate-900 focus:bg-white focus:outline-none transition ${
                        fieldErrors.pincode
                          ? 'border-rose-400 focus:border-rose-500'
                          : 'border-slate-300 focus:border-[#2874F0]'
                      }`}
                    />
                    {fieldErrors.pincode ? (
                      <p className="mt-1 text-xs text-rose-600 font-medium">
                        {fieldErrors.pincode}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">
                        Enter your 6-digit local store pincode (e.g., 100001)
                      </p>
                    )}
                  </div>
                </div>
              </section>

              {/* Section 3: Multi-Select Product Categories & Description */}
              <section className="space-y-4">
                <div className="border-b border-slate-100 pb-2 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      3. Product Categories &amp; Catalog Description
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tap one or more categories you plan to sell on Smart Basket.
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#2874F0] tabular-nums whitespace-nowrap shrink-0">
                    {selectedCategories.length} selected
                  </span>
                </div>

                <div>
                  <div
                    role="group"
                    aria-label="Select product categories"
                    className="grid grid-cols-2 sm:grid-cols-3 gap-2.5"
                  >
                    {categoryOptions.map((cat) => {
                      const active = selectedCategories.includes(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => toggleCategory(cat)}
                          aria-pressed={active}
                          className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-left text-xs font-semibold transition flex items-center justify-between gap-2 ${
                            active
                              ? 'bg-[#2874F0] text-white border-[#2874F0] shadow-xs'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#2874F0]/50 hover:bg-blue-50/40'
                          }`}
                        >
                          <span className="truncate">{cat}</span>
                          <i
                            className={`fa-solid text-xs shrink-0 ${
                              active ? 'fa-circle-check text-[#FFE500]' : 'fa-plus text-slate-400'
                            }`}
                          ></i>
                        </button>
                      );
                    })}
                  </div>
                  {fieldErrors.categories && (
                    <p className="mt-1.5 text-xs text-rose-600 font-medium">
                      {fieldErrors.categories}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="seller-product-description"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Product Description <span className="text-rose-500">*</span>
                    </label>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {productDescription.trim().length}/600
                    </span>
                  </div>
                  <textarea
                    id="seller-product-description"
                    rows={3}
                    value={productDescription}
                    onChange={(e) => {
                      setProductDescription(e.target.value.slice(0, 600));
                      if (fieldErrors.productDescription) {
                        setFieldErrors((p) => ({ ...p, productDescription: '' }));
                      }
                    }}
                    placeholder="Tell us about your products, top brands, pricing range, and stock availability (e.g., fresh daily groceries, branded smartphones & accessories, ethnic & casual wear)..."
                    className={`w-full p-3.5 rounded-xl bg-slate-50 border text-sm text-slate-900 focus:bg-white focus:outline-none transition ${
                      fieldErrors.productDescription
                        ? 'border-rose-400 focus:border-rose-500'
                        : 'border-slate-300 focus:border-[#2874F0]'
                    }`}
                  />
                  {fieldErrors.productDescription && (
                    <p className="mt-1 text-xs text-rose-600 font-medium">
                      {fieldErrors.productDescription}
                    </p>
                  )}
                </div>
              </section>

              {/* Section 4: Shop Logo / Storefront Image (File Upload + Direct URL) */}
              <section className="space-y-4">
                <div className="border-b border-slate-100 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      4. Shop Logo / Storefront Image{' '}
                      <span className="text-slate-400 font-normal">(Optional)</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Upload a photo from your device or paste a direct image URL.
                    </p>
                  </div>
                  <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setLogoMode('upload');
                        setLogoPreviewError(false);
                      }}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                        logoMode === 'upload'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Upload File
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLogoMode('url');
                        setLogoPreviewError(false);
                      }}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                        logoMode === 'url'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Image URL
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  {/* Live Shop Logo Preview Box */}
                  <div className="sm:col-span-4 flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 min-h-[144px]">
                    {activeShopLogo && !logoPreviewError ? (
                      <div className="relative w-24 h-24 rounded-xl overflow-hidden border border-slate-200 bg-white">
                        <img
                          src={activeShopLogo}
                          alt={`${shopName || 'Shop'} logo preview`}
                          referrerPolicy="no-referrer"
                          onError={() => setLogoPreviewError(true)}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="w-24 h-24 rounded-xl border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-400">
                        <i className="fa-solid fa-store text-2xl mb-1"></i>
                        <span className="text-[11px] font-medium">Logo Preview</span>
                      </div>
                    )}
                    {activeShopLogo && !logoPreviewError && (
                      <p className="mt-2 text-[11px] font-medium text-emerald-700 text-center truncate max-w-full">
                        {logoMode === 'upload'
                          ? uploadedLogoLabel || 'Image uploaded'
                          : 'Live URL preview'}
                      </p>
                    )}
                  </div>

                  {/* Input Controls */}
                  <div className="sm:col-span-8 space-y-3">
                    {logoMode === 'upload' ? (
                      <div className="space-y-2.5">
                        <label className="flex flex-col items-center justify-center min-h-[96px] px-4 py-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-blue-50/40 hover:border-[#2874F0] cursor-pointer transition text-center">
                          <i className="fa-solid fa-cloud-arrow-up text-xl text-[#2874F0] mb-1.5"></i>
                          <span className="text-xs font-bold text-slate-800">
                            {logoUploading
                              ? 'Compressing image...'
                              : uploadedLogoDataUrl
                              ? 'Tap to replace Shop Logo image'
                              : 'Tap to upload Shop Logo / Photo'}
                          </span>
                          <span className="text-[11px] text-slate-500 mt-0.5">
                            JPG, PNG, or WebP · Auto-compressed for fast loading
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleLogoFileChange}
                            className="hidden"
                          />
                        </label>
                        {uploadedLogoDataUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setUploadedLogoDataUrl('');
                              setUploadedLogoLabel('');
                            }}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition"
                          >
                            Remove uploaded image
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <label
                          htmlFor="seller-logo-url"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Direct Image URL
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="seller-logo-url"
                            type="url"
                            value={logoUrlInput}
                            onChange={(e) => {
                              setLogoUrlInput(e.target.value);
                              setLogoPreviewError(false);
                              if (fieldErrors.shopLogo) {
                                setFieldErrors((p) => ({ ...p, shopLogo: '' }));
                              }
                            }}
                            placeholder="https://example.com/my-shop-logo.png"
                            className={`flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-50 border text-sm text-slate-900 focus:bg-white focus:outline-none transition ${
                              fieldErrors.shopLogo || logoPreviewError
                                ? 'border-rose-400 focus:border-rose-500'
                                : 'border-slate-300 focus:border-[#2874F0]'
                            }`}
                          />
                          {logoUrlInput && (
                            <button
                              type="button"
                              onClick={() => {
                                setLogoUrlInput('');
                                setLogoPreviewError(false);
                              }}
                              className="min-h-[44px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100 whitespace-nowrap shrink-0"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        {logoPreviewError && (
                          <p className="text-xs text-rose-600 font-medium">
                            Could not load preview from this URL. Verify the link or switch to Upload
                            File.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                {fieldErrors.shopLogo && (
                  <p className="text-xs text-rose-600 font-medium">{fieldErrors.shopLogo}</p>
                )}
              </section>

              {/* Optional Business KYC & Payout Section (Keeps existing KYC & Payout workflow intact) */}
              <section className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowOptionalKyc((v) => !v)}
                  className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition"
                >
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      Optional Business KYC &amp; Payout Details
                    </p>
                    <p className="text-[11px] text-slate-500">
                      GSTIN/PAN, UPI / Bank Account, or ID Proof (can also be added after approval)
                    </p>
                  </div>
                  <i
                    className={`fa-solid fa-chevron-down text-xs text-slate-500 transition-transform ${
                      showOptionalKyc ? 'rotate-180' : ''
                    }`}
                  ></i>
                </button>

                {showOptionalKyc && (
                  <div className="px-4 pb-4 pt-2 border-t border-slate-200/80 space-y-3.5 bg-white">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          GSTIN / PAN (Optional)
                        </label>
                        <input
                          type="text"
                          value={gstOrPan}
                          onChange={(e) => setGstOrPan(e.target.value.toUpperCase())}
                          placeholder="e.g. 07ABCDE1234F1Z5"
                          className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-mono uppercase focus:bg-white focus:border-[#2874F0] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Bank Account / UPI ID (Optional)
                        </label>
                        <input
                          type="text"
                          value={payoutAccount}
                          onChange={(e) => setPayoutAccount(e.target.value)}
                          placeholder="e.g. myshop@upi or A/C & IFSC"
                          className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:bg-white focus:border-[#2874F0] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div>
                        <p className="text-xs font-semibold text-slate-700">
                          ID Proof Upload (Optional)
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Aadhaar, PAN, or Shop License photo for faster review
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-50 text-[#2874F0] text-xs font-bold cursor-pointer hover:bg-blue-100 whitespace-nowrap">
                        <i className="fa-solid fa-id-card"></i>
                        <span>
                          {idProofUploading
                            ? 'Processing...'
                            : idProofPhoto
                            ? 'Change ID'
                            : 'Upload ID'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleIdProofChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                    {idProofPhoto && (
                      <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={idProofPhoto}
                            alt="ID proof preview"
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-md object-cover border border-emerald-200 shrink-0"
                          />
                          <span className="text-xs font-semibold text-emerald-900 truncate">
                            {idProofLabel || 'ID Proof Attached'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIdProofPhoto('');
                            setIdProofLabel('');
                          }}
                          className="min-h-[36px] px-2.5 py-1 rounded text-xs font-semibold text-rose-600 hover:bg-rose-100 shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Submit Button */}
              <div className="pt-1 space-y-3">
                <button
                  type="submit"
                  disabled={submitting || logoUploading || idProofUploading || mobileCheck.checking}
                  className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#FB641B] text-white text-sm font-bold hover:bg-[#e55812] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
                >
                  <i className="fa-solid fa-paper-plane"></i>
                  <span>
                    {submitting
                      ? 'Submitting Application...'
                      : isResubmitMode
                      ? 'Resubmit Seller Application'
                      : 'Submit Seller Application'}
                  </span>
                </button>
                <p className="text-xs text-slate-500 text-center">
                  Your application will be saved to Firestore with status{' '}
                  <strong className="text-slate-700">Pending</strong> until Master Admin approves it.
                </p>
              </div>
            </form>
          </div>

          {/* Desktop / Companion Onboarding Guide Column */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">How Seller Onboarding Works</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Fast local verification for city &amp; regional merchants
                </p>
              </div>

              <ol className="space-y-3.5 text-xs">
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-blue-50 text-[#2874F0] font-bold flex items-center justify-center shrink-0 tabular-nums">
                    1
                  </span>
                  <div>
                    <p className="font-semibold text-slate-900">Submit Shop Application</p>
                    <p className="text-slate-500 mt-0.5 leading-relaxed">
                      Fill in your contact details, shop address, product categories, and logo.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-amber-50 text-amber-700 font-bold flex items-center justify-center shrink-0 tabular-nums">
                    2
                  </span>
                  <div>
                    <p className="font-semibold text-slate-900">Master Admin Review</p>
                    <p className="text-slate-500 mt-0.5 leading-relaxed">
                      Track your live approval status (Pending, Approved, or Rejected with feedback)
                      in real time.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-700 font-bold flex items-center justify-center shrink-0 tabular-nums">
                    3
                  </span>
                  <div>
                    <p className="font-semibold text-slate-900">Unlock Seller Dashboard</p>
                    <p className="text-slate-500 mt-0.5 leading-relaxed">
                      Once approved, immediately upload products, manage local orders, and receive
                      payouts.
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 text-xs">
              <p className="font-bold text-slate-900">Application Safeguards</p>
              <p className="text-slate-600 leading-relaxed">
                Duplicate applications with the same 10-digit mobile number or Firebase user account
                are automatically prevented. Seller Dashboard and Product Upload stay locked until
                your application status becomes <strong className="text-slate-800">Approved</strong>.
              </p>
              <p className="text-slate-500 pt-1">
                Need help? Contact{' '}
                <a
                  href="mailto:sabreensheikh545@gmail.com"
                  className="text-[#2874F0] font-semibold hover:underline"
                >
                  sabreensheikh545@gmail.com
                </a>
              </p>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
};
