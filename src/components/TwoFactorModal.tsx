import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Lock, RefreshCw, ShieldCheck, X } from 'lucide-react';
import {
  TwoFactorChannelMode,
  TwoFactorPurpose,
  requestTwoFactorChallenge,
  verifyTwoFactorChallenge,
} from '../services/twoFactorService';

export interface TwoFactorModalProps {
  open: boolean;
  uid: string;
  email: string;
  purpose: TwoFactorPurpose;
  title: string;
  subtitle?: string;
  onVerified: (token: string) => void;
  onCancel: () => void;
}

export const TwoFactorModal: React.FC<TwoFactorModalProps> = ({
  open,
  uid,
  email,
  purpose,
  title,
  subtitle,
  onVerified,
  onCancel,
}) => {
  const [challengeId, setChallengeId] = useState('');
  const [channelMode, setChannelMode] = useState<TwoFactorChannelMode>('cloud_function');
  const [maskedDest, setMaskedDest] = useState('');
  const [authenticatorCode, setAuthenticatorCode] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);

  const requestNewCode = async () => {
    if (!uid || !email) {
      setError('Authenticated Firebase account is required for 2FA.');
      return;
    }
    setRequesting(true);
    setError('');
    setCodeInput('');
    try {
      const res = await requestTwoFactorChallenge({ uid, email, purpose });
      if (!res.success || !res.challengeId) {
        setError(res.message || 'Unable to generate 2FA verification code. Please try again.');
      } else {
        setChallengeId(res.challengeId);
        setChannelMode(res.mode || 'firestore');
        setMaskedDest(res.maskedDestination || email);
        setAuthenticatorCode(res.authenticatorCode || '');
        setSecondsLeft(Number(res.expiresInSeconds || 300));
      }
    } catch {
      setError('Unable to reach Firebase verification service. Please check your internet connection and retry.');
    } finally {
      setRequesting(false);
    }
  };

  useEffect(() => {
    if (open) {
      void requestNewCode();
    } else {
      setChallengeId('');
      setAuthenticatorCode('');
      setCodeInput('');
      setError('');
      setSecondsLeft(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, uid, email, purpose]);

  useEffect(() => {
    if (!open || secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, secondsLeft]);

  if (!open) return null;

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = codeInput.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setError('Enter the 6-digit verification code.');
      return;
    }
    if (!challengeId) {
      setError('Request a fresh 6-digit verification code first.');
      return;
    }
    setVerifying(true);
    setError('');
    try {
      const res = await verifyTwoFactorChallenge({
        challengeId,
        uid,
        code: cleanCode,
        mode: channelMode,
      });
      if (!res.success || !res.verified) {
        setError(res.message || 'Verification failed. Please check the code and try again.');
        return;
      }
      onVerified(String(res.token || 'verified'));
    } catch {
      setError('Unable to verify 2FA code right now. Please try again.');
    } finally {
      setVerifying(false);
    }
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const verificationBadgeLabel =
    channelMode === 'cloud_function'
      ? 'Firebase Cloud Verified'
      : channelMode === 'firestore'
      ? 'Firebase Auth & Firestore Verified'
      : 'Firebase Auth Verified';

  return (
    <div className="fixed inset-0 z-[90] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-md rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="bg-[#0F172A] px-5 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#2874F0] text-[#FFE500] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold truncate">{title}</h2>
              <p className="text-[11px] text-slate-300 truncate">
                Two-Factor Security Verification (2FA)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close 2FA modal"
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleVerify} className="p-5 space-y-4">
          {subtitle && <p className="text-xs text-slate-600 leading-relaxed">{subtitle}</p>}

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-600">
              <span className="font-semibold flex items-center gap-1.5 min-w-0">
                <Lock className="w-3.5 h-3.5 text-[#2874F0] shrink-0" />
                <span className="truncate">
                  Account: <strong className="text-slate-900">{maskedDest || email}</strong>
                </span>
              </span>
              {secondsLeft > 0 && (
                <span className="font-mono font-bold text-emerald-700 tabular-nums shrink-0 ml-2">
                  {mins}:{secs}
                </span>
              )}
            </div>

            {authenticatorCode && (
              <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                    Smart Basket Authenticator Code
                  </p>
                  <p className="text-lg font-mono font-extrabold tracking-[0.25em] text-slate-900 tabular-nums mt-0.5">
                    {authenticatorCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCodeInput(authenticatorCode);
                    setError('');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-[11px] font-bold transition shrink-0"
                >
                  Auto-Fill
                </button>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[#2874F0]" />
              Enter 6-Digit 2FA Verification Code
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              autoFocus
              required
              value={codeInput}
              onChange={(e) => {
                setError('');
                setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6));
              }}
              placeholder="• • • • • •"
              className="w-full text-center tracking-[0.45em] font-mono font-extrabold text-2xl py-3 rounded-xl border-2 border-slate-300 focus:border-[#2874F0] outline-none tabular-nums"
            />
            {error && <p className="text-xs font-semibold text-rose-600 mt-2">{error}</p>}
          </div>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              disabled={requesting}
              onClick={requestNewCode}
              className="text-[#2874F0] hover:underline font-bold inline-flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${requesting ? 'animate-spin' : ''}`} />
              {requesting ? 'Generating...' : 'Resend 6-digit code'}
            </button>
            <span className="text-[11px] text-slate-500">{verificationBadgeLabel}</span>
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={verifying || requesting || codeInput.length !== 6 || !challengeId}
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold disabled:opacity-50 transition inline-flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              {verifying ? 'Verifying...' : 'Verify & Continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
