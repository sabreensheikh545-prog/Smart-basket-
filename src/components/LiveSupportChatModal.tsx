import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, ShieldCheck, X } from 'lucide-react';
import { Order, StoreSettings, SupportChatThread, User } from '../types';
import {
  markSupportChatReadFirestore,
  sendSupportChatMessageFirestore,
  subscribeCustomerSupportChatFirestore,
} from '../services/firestoreService';
import { AppLanguage, t } from '../utils/i18n';

interface LiveSupportChatModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  orders: Order[];
  storeSettings: StoreSettings;
  lang: AppLanguage;
  onRequireLogin: () => void;
}

export function buildSupportWhatsAppUrl(
  supportPhone: string,
  user: User | null,
  orderId?: number | ''
): string {
  const digits = (supportPhone || '919876543210').replace(/\D/g, '');
  const phoneWithCountry = digits.length === 10 ? `91${digits}` : digits || '919876543210';
  const lines = [
    'Hello Smart Basket Support,',
    user ? `Customer: ${user.name}${user.phone ? ` (+91 ${user.phone})` : ''}` : 'Customer Inquiry',
    orderId ? `Order ID: #${orderId}` : 'General Support Inquiry',
    'I need assistance with my order/account.',
  ];
  return `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export const LiveSupportChatModal: React.FC<LiveSupportChatModalProps> = ({
  open,
  onClose,
  user,
  orders,
  storeSettings,
  lang,
  onRequireLogin,
}) => {
  const [thread, setThread] = useState<SupportChatThread | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<number | ''>('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  const userKey = user?.uid || user?.docId || (user ? String(user.id) : '');

  useEffect(() => {
    if (!open || !userKey) return;
    const unsub = subscribeCustomerSupportChatFirestore(userKey, (data) => {
      setThread(data);
      if (data && data.unreadByCustomer > 0) {
        void markSupportChatReadFirestore(userKey, 'customer');
      }
    });
    return () => unsub();
  }, [open, userKey]);

  useEffect(() => {
    if (open && orders.length > 0 && selectedOrderId === '') {
      setSelectedOrderId(orders[0].id);
    }
  }, [open, orders, selectedOrderId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [thread?.messages.length, open]);

  if (!open) return null;

  const waUrl = buildSupportWhatsAppUrl(storeSettings.supportPhone, user, selectedOrderId);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !userKey) {
      onRequireLogin();
      return;
    }
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError('');
    const res = await sendSupportChatMessageFirestore({
      threadUserId: userKey,
      customerName: user.name,
      customerEmail: user.email,
      customerPhone: user.phone,
      orderId: selectedOrderId ? Number(selectedOrderId) : undefined,
      senderRole: 'customer',
      senderName: user.name,
      text,
    });
    setSending(false);
    if (!res.success) {
      setError(res.message);
      return;
    }
    setDraft('');
  };

  return (
    <div className="fixed inset-0 z-[85] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg h-[85vh] sm:h-[600px] rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-[#2874F0] px-4 py-3.5 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5 text-[#FFE500]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold truncate">{t(lang, 'liveChatSupport')}</h2>
              <p className="text-[11px] text-blue-100 truncate">
                {lang === 'hi'
                  ? 'Smart Basket एडमिन के साथ रियल-टाइम चैट'
                  : 'Real-time direct chat with Smart Basket Support'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition"
            >
              <i className="fa-brands fa-whatsapp text-sm"></i>
              <span>WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/15 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Order Context Bar */}
        {orders.length > 0 && (
          <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11px] font-bold text-slate-600 whitespace-nowrap">
              {lang === 'hi' ? 'ऑर्डर चुनें:' : 'Order Context:'}
            </span>
            <select
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value ? Number(e.target.value) : '')}
              className="flex-1 max-w-[260px] h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
            >
              <option value="">General Inquiry</option>
              {orders.slice(0, 15).map((o) => (
                <option key={o.id} value={o.id}>
                  Order #{o.id} — ₹{o.total_amount} ({o.status})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F1F3F6]">
          {!user ? (
            <div className="bg-white rounded-xl border border-slate-200 p-6 text-center space-y-3 my-8">
              <ShieldCheck className="w-10 h-10 text-[#2874F0] mx-auto" />
              <p className="text-sm font-bold text-slate-900">
                {lang === 'hi'
                  ? 'लाइव चैट के लिए लॉगिन करें'
                  : 'Sign in to start Live Chat Support'}
              </p>
              <p className="text-xs text-slate-500">
                {lang === 'hi'
                  ? 'या तुरंत व्हाट्सएप सहायता का उपयोग करें।'
                  : 'Or tap WhatsApp above to reach our support team directly.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireLogin();
                }}
                className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold"
              >
                {t(lang, 'login')}
              </button>
            </div>
          ) : !thread || thread.messages.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-5 text-center space-y-2 my-6">
              <MessageCircle className="w-9 h-9 text-[#2874F0] mx-auto" />
              <p className="text-sm font-bold text-slate-900">
                {lang === 'hi'
                  ? `नमस्ते ${user.name}! हम आपकी कैसे मदद कर सकते हैं?`
                  : `Hi ${user.name}! How can Smart Basket Support help you?`}
              </p>
              <p className="text-xs text-slate-500">
                {lang === 'hi'
                  ? 'नीचे संदेश भेजें — हमारे एडमिन तुरंत लाइव जवाब देंगे।'
                  : 'Send a message below — your chat syncs live with our Admin Support Desk.'}
              </p>
            </div>
          ) : (
            thread.messages.map((msg) => {
              const isMe = msg.senderRole === 'customer';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed shadow-2xs ${
                      isMe
                        ? 'bg-[#2874F0] text-white rounded-br-sm'
                        : 'bg-white text-slate-900 border border-slate-200 rounded-bl-sm'
                    }`}
                  >
                    {!isMe && (
                      <p className="text-[10px] font-extrabold text-[#2874F0] mb-0.5">
                        {msg.senderName}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    <p
                      className={`text-[9px] mt-1 text-right ${
                        isMe ? 'text-blue-100' : 'text-slate-400'
                      }`}
                    >
                      {new Date(msg.created_at).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Input Composer */}
        {user && (
          <form
            onSubmit={handleSend}
            className="p-3 bg-white border-t border-slate-200 space-y-1.5 shrink-0"
          >
            {error && <p className="text-[11px] font-semibold text-rose-600 px-1">{error}</p>}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  lang === 'hi'
                    ? 'अपना संदेश लिखें...'
                    : 'Type your message to Smart Basket Support...'
                }
                className="flex-1 h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm focus:bg-white focus:border-[#2874F0] outline-none"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="h-10 px-4 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold disabled:opacity-50 transition inline-flex items-center gap-1.5 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{lang === 'hi' ? 'भेजें' : 'Send'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
