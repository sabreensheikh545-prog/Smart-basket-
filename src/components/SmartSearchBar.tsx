import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  addRecentSearchLocal,
  clearRecentSearchesLocal,
  getRecentSearchesLocal,
  removeRecentSearchLocal,
} from '../store/localStore';
import { Category, Product, formatINR } from '../types';
import { AppLanguage, getLocalizedCategoryName, t } from '../utils/i18n';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSubmitSearch: (term: string) => void;
  onSelectProduct: (product: Product) => void;
  onSelectCategory: (category: Category) => void;
  products: Product[];
  categories: Category[];
  variant?: 'desktop' | 'mobile';
  lang?: AppLanguage;
  onNotify?: (text: string, type?: 'info' | 'success' | 'error') => void;
}

interface SpeechRecognitionResultItem {
  isFinal?: boolean;
  0: { transcript: string };
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onresult: ((ev: { results: ArrayLike<SpeechRecognitionResultItem> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;
type VoiceLang = 'en-IN' | 'hi-IN';

export const SmartSearchBar: React.FC<Props> = ({
  value,
  onChange,
  onSubmitSearch,
  onSelectProduct,
  onSelectCategory,
  products,
  categories,
  variant = 'desktop',
  lang = 'en',
  onNotify,
}) => {
  const [open, setOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => getRecentSearchesLocal());

  // Voice Search Modal & Live Transcript State
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<VoiceLang>(lang === 'hi' ? 'hi-IN' : 'en-IN');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');

  useEffect(() => {
    setVoiceLang(lang === 'hi' ? 'hi-IN' : 'en-IN');
  }, [lang]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const liveTranscriptRef = useRef('');
  const committedByResultRef = useRef(false);
  const voiceSessionIdRef = useRef(0);
  const micPermissionGrantedRef = useRef(false);

  const stopRecognition = useCallback((abort = true) => {
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.onstart = null;
        if (abort) {
          rec.abort();
        } else {
          rec.stop();
        }
      } catch {
        // ignore browser cleanup errors
      }
    }
    setIsListening(false);
  }, []);

  const commitSearch = useCallback(
    (term: string) => {
      const clean = term.trim();
      if (clean.length >= 2) {
        setRecentSearches(addRecentSearchLocal(clean));
      }
      onChange(clean);
      onSubmitSearch(clean);
      setOpen(false);
    },
    [onChange, onSubmitSearch]
  );

  const closeVoiceModal = useCallback(() => {
    voiceSessionIdRef.current += 1;
    stopRecognition(true);
    setIsRequestingPermission(false);
    setVoiceModalOpen(false);
    setVoiceError('');
    setLiveTranscript('');
    liveTranscriptRef.current = '';
  }, [stopRecognition]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        if (voiceModalOpen) {
          closeVoiceModal();
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [voiceModalOpen, closeVoiceModal]);

  useEffect(() => {
    return () => {
      voiceSessionIdRef.current += 1;
      stopRecognition(true);
    };
  }, [stopRecognition]);

  const cleanQuery = value.trim().toLowerCase();

  const matchingCategories = useMemo(() => {
    if (!cleanQuery) return categories.slice(0, 6);
    return categories.filter((c) => c.name.toLowerCase().includes(cleanQuery)).slice(0, 4);
  }, [categories, cleanQuery]);

  const matchingProducts = useMemo(() => {
    if (!cleanQuery) return [];
    return products
      .filter((p) => {
        const catName = categories.find((c) => c.id === p.cat_id)?.name?.toLowerCase() || '';
        return (
          p.name.toLowerCase().includes(cleanQuery) ||
          p.description.toLowerCase().includes(cleanQuery) ||
          catName.includes(cleanQuery)
        );
      })
      .slice(0, 6);
  }, [products, categories, cleanQuery]);

  const ensureMicrophonePermission = useCallback(
    async (lang: VoiceLang): Promise<{ granted: boolean; errorMessage?: string }> => {
      if (typeof navigator === 'undefined') {
        return { granted: true };
      }

      // Check existing permission state if Permissions API supports 'microphone'
      let queriedState: PermissionState | null = null;
      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        try {
          const status = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          queriedState = status.state;
          if (status.state === 'granted' && micPermissionGrantedRef.current) {
            return { granted: true };
          }
        } catch {
          // Some Android WebViews / Safari builds do not support querying 'microphone'
        }
      }

      // If already verified in this session and not revoked, avoid re-opening the mic stream
      if (micPermissionGrantedRef.current && queriedState !== 'denied' && queriedState !== 'prompt') {
        return { granted: true };
      }

      // Request runtime audio capture permission via MediaDevices API.
      // On Android Capacitor WebView, this invokes BridgeWebChromeClient.onPermissionRequest,
      // which smoothly triggers the native Android RECORD_AUDIO runtime permission dialog.
      if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          // Immediately release hardware mic tracks so SpeechRecognition can claim audio input cleanly
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              // ignore cleanup errors
            }
          });
          micPermissionGrantedRef.current = true;
          // Brief audio HAL handoff delay on Android devices before starting SpeechRecognition
          await new Promise((resolve) => window.setTimeout(resolve, 120));
          return { granted: true };
        } catch (err) {
          micPermissionGrantedRef.current = false;
          const errName = (err as { name?: string })?.name || '';

          if (
            errName === 'NotAllowedError' ||
            errName === 'PermissionDeniedError' ||
            errName === 'SecurityError'
          ) {
            return {
              granted: false,
              errorMessage:
                lang === 'hi-IN'
                  ? 'माइक्रोफ़ोन अनुमति अस्वीकार की गई। कृपया Android App Settings (Smart Basket > Permissions > Microphone) या ब्राउज़र सेटिंग में माइक्रोफ़ोन अनुमति दें और फिर से प्रयास करें।'
                  : 'Microphone permission was denied. Please allow Microphone access in Android App Settings (Smart Basket > Permissions > Microphone) or browser site settings, then tap Try Again.',
            };
          }

          if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
            return {
              granted: false,
              errorMessage:
                lang === 'hi-IN'
                  ? 'इस डिवाइस पर कोई माइक्रोफ़ोन नहीं मिला। कृपया टाइप करके खोजें।'
                  : 'No microphone was detected on this device. Connect a mic or type your search.',
            };
          }

          if (errName === 'NotReadableError' || errName === 'TrackStartError') {
            return {
              granted: false,
              errorMessage:
                lang === 'hi-IN'
                  ? 'माइक्रोफ़ोन किसी अन्य ऐप द्वारा उपयोग किया जा रहा है। कृपया अन्य ऑडियो ऐप बंद करें और फिर से प्रयास करें।'
                  : 'Microphone is currently in use by another app. Close other audio apps and tap Try Again.',
            };
          }

          // For other unexpected mediaDevices errors, allow SpeechRecognition fallback to attempt directly
          return { granted: true };
        }
      }

      return { granted: true };
    },
    []
  );

  const startVoiceSession = useCallback(
    async (lang: VoiceLang) => {
      const sessionId = voiceSessionIdRef.current + 1;
      voiceSessionIdRef.current = sessionId;

      stopRecognition(true);
      setVoiceModalOpen(true);
      setVoiceError('');
      setLiveTranscript('');
      liveTranscriptRef.current = '';
      committedByResultRef.current = false;
      setOpen(false);

      const win = window as unknown as {
        SpeechRecognition?: SpeechRecognitionCtor;
        webkitSpeechRecognition?: SpeechRecognitionCtor;
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

      if (!SpeechRec) {
        const msg =
          'Voice search is not supported in this browser. Try Chrome, Edge, or Android Chrome, or type your search instead.';
        setIsRequestingPermission(false);
        setVoiceError(msg);
        setIsListening(false);
        onNotify?.('Voice search is not supported in this browser.', 'info');
        return;
      }

      setIsRequestingPermission(true);
      const permissionResult = await ensureMicrophonePermission(lang);

      // Abort if user closed the modal or started a newer session while permission dialog was open
      if (voiceSessionIdRef.current !== sessionId) {
        return;
      }

      setIsRequestingPermission(false);

      if (!permissionResult.granted) {
        setIsListening(false);
        setVoiceError(
          permissionResult.errorMessage ||
            'Microphone permission is required for Voice Search. Please allow access and tap Try Again.'
        );
        onNotify?.('Microphone permission denied. Allow mic access to use voice search.', 'error');
        return;
      }

      try {
        const recognition = new SpeechRec();
        recognition.lang = lang;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.continuous = false;

        recognition.onstart = () => {
          if (voiceSessionIdRef.current !== sessionId) return;
          setIsListening(true);
          setVoiceError('');
        };

        recognition.onresult = (event) => {
          if (voiceSessionIdRef.current !== sessionId) return;
          let combined = '';
          let hasFinal = false;
          for (let i = 0; i < event.results.length; i += 1) {
            const res = event.results[i];
            const piece = res?.[0]?.transcript || '';
            combined += piece;
            if (res?.isFinal) {
              hasFinal = true;
            }
          }
          const cleanText = combined.trim();
          liveTranscriptRef.current = cleanText;
          setLiveTranscript(cleanText);

          if (hasFinal && cleanText) {
            committedByResultRef.current = true;
            stopRecognition(true);
            setVoiceModalOpen(false);
            commitSearch(cleanText);
            onNotify?.(`Searching for "${cleanText}"`, 'success');
          }
        };

        recognition.onerror = (ev) => {
          if (voiceSessionIdRef.current !== sessionId) return;
          setIsListening(false);
          const errCode = ev?.error || '';
          if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
            micPermissionGrantedRef.current = false;
            const msg =
              lang === 'hi-IN'
                ? 'माइक्रोफ़ोन अनुमति अस्वीकार की गई। कृपया Android App Settings या ब्राउज़र सेटिंग में माइक्रोफ़ोन अनुमति दें और फिर से प्रयास करें।'
                : 'Microphone permission was denied. Please allow Microphone access in Android App Settings or browser site settings and tap Try Again.';
            setVoiceError(msg);
            onNotify?.('Microphone permission denied. Allow mic access to use voice search.', 'error');
          } else if (errCode === 'audio-capture') {
            setVoiceError(
              'No microphone was detected on this device. Connect a mic or type your search.'
            );
          } else if (errCode === 'no-speech') {
            setVoiceError(
              lang === 'hi-IN'
                ? 'कोई आवाज़ सुनाई नहीं दी। माइक पर टैप करके फिर से बोलें।'
                : 'No speech detected. Tap the microphone and speak clearly.'
            );
          } else if (errCode === 'network') {
            setVoiceError(
              'Speech recognition requires an active internet connection. Please check your network and try again.'
            );
          } else if (errCode !== 'aborted') {
            setVoiceError('Could not capture voice right now. Please tap Try Again.');
          }
        };

        recognition.onend = () => {
          if (voiceSessionIdRef.current !== sessionId) return;
          setIsListening(false);
          if (!committedByResultRef.current && liveTranscriptRef.current.trim()) {
            const spoken = liveTranscriptRef.current.trim();
            committedByResultRef.current = true;
            setVoiceModalOpen(false);
            commitSearch(spoken);
            onNotify?.(`Searching for "${spoken}"`, 'success');
          }
        };

        recognitionRef.current = recognition;
        setIsListening(true);
        recognition.start();
      } catch {
        setIsListening(false);
        setVoiceError(
          'Unable to start microphone right now. Please allow microphone access or type your search.'
        );
      }
    },
    [stopRecognition, ensureMicrophonePermission, commitSearch, onNotify]
  );

  const handleMicButtonClick = () => {
    if (voiceModalOpen && (isListening || isRequestingPermission)) {
      closeVoiceModal();
      return;
    }
    void startVoiceSession(voiceLang);
  };

  const handleSwitchVoiceLang = (nextLang: VoiceLang) => {
    setVoiceLang(nextLang);
    if (voiceModalOpen) {
      void startVoiceSession(nextLang);
    }
  };

  const handleCommitSpokenNow = () => {
    const spoken = liveTranscriptRef.current.trim() || liveTranscript.trim();
    if (!spoken) return;
    committedByResultRef.current = true;
    stopRecognition(true);
    setVoiceModalOpen(false);
    commitSearch(spoken);
    onNotify?.(`Searching for "${spoken}"`, 'success');
  };

  const isMobile = variant === 'mobile';

  return (
    <div ref={containerRef} className="relative w-full">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          commitSearch(value);
        }}
        className="relative w-full flex items-center"
      >
        {isMobile && (
          <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3.5 pointer-events-none"></i>
        )}
        <input
          type="text"
          value={value}
          onFocus={() => {
            setRecentSearches(getRecentSearchesLocal());
            setOpen(true);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          placeholder={
            isRequestingPermission
              ? lang === 'hi'
                ? 'माइक्रोफ़ोन अनुमति ली जा रही है...'
                : 'Requesting microphone permission...'
              : isListening
              ? lang === 'hi'
                ? 'सुन रहे हैं... प्रोडक्ट का नाम बोलें'
                : 'Listening... speak product name'
              : t(lang, 'searchPlaceholder')
          }
          className={`w-full h-10 rounded-md bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none shadow-xs ${
            isMobile ? 'pl-9 pr-[80px]' : 'pl-4 pr-[88px]'
          } ${isListening || isRequestingPermission ? 'ring-2 ring-[#FFE500]' : ''}`}
        />

        <div className="absolute right-1 z-10 flex items-center gap-0.5">
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(true);
              }}
              aria-label="Clear search"
              className="w-8 h-8 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
            >
              <i className="fa-solid fa-xmark text-xs"></i>
            </button>
          )}
          <button
            type="button"
            onClick={handleMicButtonClick}
            aria-label={isListening ? 'Stop voice search' : 'Voice search'}
            title={isListening ? 'Listening... tap to stop' : 'Voice Search (English / Hindi)'}
            className={`w-8 h-8 rounded-md flex items-center justify-center transition ${
              isListening
                ? 'bg-rose-600 text-white'
                : 'text-[#2874F0] hover:bg-blue-50 active:bg-blue-100'
            }`}
          >
            <i className={`fa-solid ${isListening ? 'fa-microphone-lines' : 'fa-microphone'} text-sm`}></i>
          </button>
          {!isMobile && (
            <button
              type="submit"
              aria-label="Search products"
              className="w-8 h-8 rounded-md flex items-center justify-center text-[#2874F0] hover:bg-blue-50 transition"
            >
              <i className="fa-solid fa-magnifying-glass text-sm"></i>
            </button>
          )}
        </div>
      </form>

      {/* Live Autocomplete Dropdown */}
      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden text-slate-900 max-h-[70vh] overflow-y-auto">
          {/* Recent Search Chips */}
          {recentSearches.length > 0 && (
            <div className="px-3.5 py-3 border-b border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold text-slate-500">
                  {t(lang, 'recentSearches')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearRecentSearchesLocal();
                    setRecentSearches([]);
                  }}
                  className="text-[11px] font-bold text-[#2874F0] hover:underline"
                >
                  {t(lang, 'clearAll')}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {recentSearches.map((term) => (
                  <div
                    key={term}
                    className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200/80 text-xs text-slate-700 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => commitSearch(term)}
                      className="px-2.5 py-1 hover:bg-blue-50 hover:text-[#2874F0] font-semibold inline-flex items-center gap-1.5 transition"
                    >
                      <i className="fa-solid fa-clock-rotate-left text-[10px] text-slate-400"></i>
                      <span className="max-w-[140px] truncate">{term}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${term} from recent searches`}
                      onClick={() => setRecentSearches(removeRecentSearchLocal(term))}
                      className="px-1.5 py-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                    >
                      <i className="fa-solid fa-xmark text-[10px]"></i>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Matching Real Firestore Products */}
          {cleanQuery.length > 0 && (
            <div className="py-1.5">
              {matchingProducts.length > 0 ? (
                <>
                  <p className="px-3.5 py-1 text-[11px] font-bold text-slate-400">
                    {t(lang, 'matchingProducts')}
                  </p>
                  <div className="divide-y divide-slate-100">
                    {matchingProducts.map((prod) => {
                      const rawCatName =
                        categories.find((c) => c.id === prod.cat_id)?.name || 'Smart Basket';
                      const catName =
                        rawCatName === 'Smart Basket'
                          ? rawCatName
                          : getLocalizedCategoryName(rawCatName, lang);
                      return (
                        <button
                          key={prod.docId || prod.id}
                          type="button"
                          onClick={() => {
                            setRecentSearches(
                              addRecentSearchLocal(prod.name.split(' ').slice(0, 3).join(' '))
                            );
                            setOpen(false);
                            onSelectProduct(prod);
                          }}
                          className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-blue-50/50 transition"
                        >
                          {prod.image ? (
                            <img
                              src={prod.image}
                              alt={prod.name}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-md object-cover bg-slate-100 border border-slate-200/70 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200/70 flex items-center justify-center text-slate-400 shrink-0">
                              <i className="fa-solid fa-box text-xs"></i>
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {prod.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {lang === 'hi' ? `${catName} में` : `in ${catName}`}
                            </p>
                          </div>
                          <span className="text-xs font-extrabold font-mono text-slate-900 tabular-nums shrink-0">
                            {formatINR(prod.price)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => commitSearch(value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-blue-50 text-[#2874F0] text-xs font-bold text-center border-t border-slate-100 transition"
                  >
                    {lang === 'hi'
                      ? `"${value.trim()}" के सभी परिणाम देखें`
                      : `View all results for "${value.trim()}"`}
                  </button>
                </>
              ) : (
                <div className="px-4 py-4 text-center text-xs text-slate-500">
                  {lang === 'hi'
                    ? `"${value.trim()}" के लिए कोई सीधा प्रोडक्ट नहीं मिला। कैटलॉग में खोजने के लिए Enter दबाएं।`
                    : `No direct product matches for "${value.trim()}". Press Enter to search catalog.`}
                </div>
              )}
            </div>
          )}

          {/* Matching / Popular Categories */}
          {matchingCategories.length > 0 && (
            <div className="px-3.5 py-2.5 border-t border-slate-100 bg-slate-50/50">
              <p className="text-[11px] font-bold text-slate-400 mb-2">
                {cleanQuery ? t(lang, 'matchingCategories') : t(lang, 'browseCategories')}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {matchingCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSelectCategory(cat);
                    }}
                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white border border-slate-200/80 hover:border-[#2874F0] hover:text-[#2874F0] text-left transition"
                  >
                    {cat.image ? (
                      <img
                        src={cat.image}
                        alt={cat.name}
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <span className="w-6 h-6 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                        <i className="fa-solid fa-tag text-[10px]"></i>
                      </span>
                    )}
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      {getLocalizedCategoryName(cat.name, lang)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Voice Search "Listening..." Overlay Modal (Portaled to body so sticky headers never clip it) */}
      {voiceModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] bg-slate-900/65 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={closeVoiceModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Voice Search"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-slate-900"
            >
              {/* Header */}
              <div className="px-4 py-3 bg-[#2874F0] text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <i className="fa-solid fa-microphone-lines text-[#FFE500] text-sm"></i>
                  <h2 className="text-sm font-extrabold">
                    {lang === 'hi' ? 'स्मार्ट बास्केट वॉइस सर्च' : 'Smart Basket Voice Search'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={closeVoiceModal}
                  aria-label="Close voice search"
                  className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
                >
                  <i className="fa-solid fa-xmark text-sm"></i>
                </button>
              </div>

              {/* Body */}
              <div className="p-5 flex flex-col items-center text-center space-y-4">
                {/* Language Switcher: English (India) / Hindi */}
                <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => handleSwitchVoiceLang('en-IN')}
                    className={`px-3 py-1.5 rounded-md transition whitespace-nowrap ${
                      voiceLang === 'en-IN'
                        ? 'bg-[#2874F0] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    English (IN)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchVoiceLang('hi-IN')}
                    className={`px-3 py-1.5 rounded-md transition whitespace-nowrap ${
                      voiceLang === 'hi-IN'
                        ? 'bg-[#2874F0] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    हिन्दी (HI)
                  </button>
                </div>

                {/* Animated Microphone Pulse Visual */}
                <div className="relative flex items-center justify-center my-2">
                  {(isListening || isRequestingPermission) && (
                    <>
                      <span className="absolute w-24 h-24 rounded-full bg-[#2874F0]/15 animate-ping" />
                      <span className="absolute w-20 h-20 rounded-full bg-[#2874F0]/20 animate-pulse" />
                    </>
                  )}
                  <button
                    type="button"
                    disabled={isRequestingPermission}
                    onClick={() =>
                      isListening ? stopRecognition(false) : void startVoiceSession(voiceLang)
                    }
                    aria-label={
                      isRequestingPermission
                        ? 'Requesting microphone permission'
                        : isListening
                        ? 'Stop listening'
                        : 'Start listening'
                    }
                    className={`relative z-10 w-16 h-16 rounded-full flex items-center justify-center shadow-lg transition active:scale-95 disabled:opacity-80 disabled:cursor-wait ${
                      isRequestingPermission
                        ? 'bg-[#2874F0] text-white'
                        : isListening
                        ? 'bg-rose-600 text-white hover:bg-rose-700'
                        : voiceError
                        ? 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                        : 'bg-[#2874F0] text-white hover:bg-[#1e60d5]'
                    }`}
                  >
                    <i
                      className={`fa-solid ${
                        isRequestingPermission
                          ? 'fa-spinner fa-spin'
                          : isListening
                          ? 'fa-microphone-lines'
                          : 'fa-microphone'
                      } text-2xl`}
                    ></i>
                  </button>
                </div>

                {/* Status & Live Spoken Transcript */}
                <div className="space-y-1.5 w-full">
                  <p className="text-sm font-extrabold text-slate-900">
                    {isRequestingPermission
                      ? voiceLang === 'hi-IN'
                        ? 'माइक्रोफ़ोन अनुमति ली जा रही है...'
                        : 'Requesting microphone access...'
                      : isListening
                      ? voiceLang === 'hi-IN'
                        ? 'सुन रहे हैं... उत्पाद का नाम बोलें'
                        : 'Listening...'
                      : voiceError
                      ? 'Microphone Unavailable'
                      : 'Tap the mic to speak'}
                  </p>

                  {isRequestingPermission ? (
                    <p className="text-xs text-slate-500 leading-relaxed">
                      {voiceLang === 'hi-IN'
                        ? 'वॉइस सर्च शुरू करने के लिए कृपया माइक्रोफ़ोन अनुमति (Allow) दें।'
                        : 'Please tap Allow on the microphone permission prompt to start Voice Search.'}
                    </p>
                  ) : liveTranscript ? (
                    <div className="mt-2 px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-sm font-bold text-[#1e40af] break-words">
                      &ldquo;{liveTranscript}&rdquo;
                    </div>
                  ) : voiceError ? (
                    <div className="mt-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 leading-relaxed">
                      {voiceError}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 leading-relaxed">
                      {voiceLang === 'hi-IN'
                        ? 'उदाहरण: "चावल", "मोबाइल फोन", "कपड़े", "हेडफोन"'
                        : 'Try saying a product or category name like "Mobiles", "Grocery", or "Headphones"'}
                    </p>
                  )}
                </div>

                {/* Footer Controls */}
                <div className="w-full pt-1 flex items-center gap-2">
                  {isRequestingPermission ? (
                    <button
                      type="button"
                      disabled
                      className="flex-1 h-10 rounded-lg bg-slate-200 text-slate-500 text-xs font-extrabold cursor-wait"
                    >
                      {lang === 'hi' ? 'अनुमति की प्रतीक्षा...' : 'Waiting for Permission...'}
                    </button>
                  ) : liveTranscript.trim() ? (
                    <button
                      type="button"
                      onClick={handleCommitSpokenNow}
                      className="flex-1 h-10 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold transition"
                    >
                      {lang === 'hi' ? 'अभी खोजें' : 'Search Now'}
                    </button>
                  ) : !isListening ? (
                    <button
                      type="button"
                      onClick={() => void startVoiceSession(voiceLang)}
                      className="flex-1 h-10 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold transition"
                    >
                      {lang === 'hi' ? 'पुनः प्रयास करें' : 'Try Again'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => stopRecognition(false)}
                      className="flex-1 h-10 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition"
                    >
                      {lang === 'hi' ? 'सुनना बंद करें' : 'Stop Listening'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={closeVoiceModal}
                    className="px-4 h-10 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold transition"
                  >
                    {t(lang, 'cancel')}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
