import React, { useState } from 'react';
import { BellRing, Megaphone, Send, Tag, Trash2, Sparkles, Clock } from 'lucide-react';
import { AppNotification, AppNotificationType } from '../types';
import {
  deleteNotificationFirestore,
  sendBroadcastNotificationFirestore,
} from '../services/firestoreService';

interface AdminBroadcastPanelProps {
  broadcasts: AppNotification[];
  isMasterAdmin?: boolean;
  masterAdminEmail?: string;
  onToast: (text: string, type?: 'success' | 'error' | 'info') => void;
}

const QUICK_TEMPLATES: { label: string; title: string; body: string; type: AppNotificationType }[] = [
  {
    label: 'Flash Sale Offer',
    title: 'Smart Basket Flash Sale Live!',
    body: 'Save big on daily essentials & top picks delivered fast across your city and local delivery zones. Tap Coupons to claim your offer!',
    type: 'promo',
  },
  {
    label: 'Free Express Delivery',
    title: 'Free Express Delivery Today in Your Area',
    body: 'Order now for same-day / next-day dispatch from our Main Dispatch Hub with zero delivery fees on eligible baskets.',
    type: 'promo',
  },
  {
    label: 'Price Drop Announcement',
    title: 'Fresh Price Drops Just Landed!',
    body: 'We lowered prices across trending items in Smart Basket. Check the Shop catalog before stock runs out.',
    type: 'promo',
  },
];

export const AdminBroadcastPanel: React.FC<AdminBroadcastPanelProps> = ({
  broadcasts,
  isMasterAdmin = true,
  masterAdminEmail = 'sabreensheikh545@gmail.com',
  onToast,
}) => {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState<AppNotificationType>('promo');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMasterAdmin) {
      onToast(`Only Master Admin (${masterAdminEmail}) can send app-wide broadcasts.`, 'error');
      return;
    }
    if (!title.trim() || !body.trim()) {
      onToast('Enter both a notification title and message.', 'error');
      return;
    }
    setSending(true);
    try {
      const res = await sendBroadcastNotificationFirestore({
        title: title.trim(),
        body: body.trim(),
        type,
      });
      if (res.success) {
        onToast(res.message, 'success');
        setTitle('');
        setBody('');
      } else {
        onToast(res.message, 'error');
      }
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (item: AppNotification) => {
    if (!isMasterAdmin) {
      onToast(`Only Master Admin (${masterAdminEmail}) can delete broadcasts.`, 'error');
      return;
    }
    if (!item.docId) return;
    setDeletingId(item.docId);
    try {
      const res = await deleteNotificationFirestore(item.docId);
      if (res.success) {
        onToast('Broadcast removed from shopper feeds.', 'info');
      } else {
        onToast('Could not delete broadcast.', 'error');
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-[#2874F0]" />
            Push &amp; In-App Offer Broadcasts
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Publish instant offer alerts &amp; store announcements directly to every shopper&apos;s header Notification Bell in real time.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg">
          <BellRing className="w-3.5 h-3.5" />
          {broadcasts.length} Active Broadcast{broadcasts.length === 1 ? '' : 's'}
        </span>
      </div>

      {!isMasterAdmin && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 font-semibold">
          Broadcast publishing is locked to Master Admin ({masterAdminEmail}).
        </div>
      )}

      {/* Quick Templates */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
          Quick Templates:
        </span>
        {QUICK_TEMPLATES.map((tpl) => (
          <button
            key={tpl.label}
            type="button"
            onClick={() => {
              setTitle(tpl.title);
              setBody(tpl.body);
              setType(tpl.type);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-xs font-semibold text-slate-700 hover:text-[#2874F0] transition flex items-center gap-1"
          >
            <Sparkles className="w-3 h-3" />
            {tpl.label}
          </button>
        ))}
      </div>

      {/* Composer Form */}
      <form onSubmit={handleSendBroadcast} className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-8">
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-bold text-slate-700">
              Broadcast Headline *
            </label>
            <span className="text-[10px] text-slate-400 font-mono tabular-nums">
              {title.length}/90
            </span>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={90}
            required
            placeholder="e.g. Weekend Mega Offer — Flat ₹100 OFF on ₹499+"
            className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-[#2874F0]"
          />
        </div>
        <div className="md:col-span-4">
          <label className="text-xs font-bold text-slate-700 block mb-1">Alert Type</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as AppNotificationType)}
            className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-[#2874F0]"
          >
            <option value="promo">Promo / Offer Alert</option>
            <option value="order_update">Store / Delivery Notice</option>
            <option value="security">Important Service Alert</option>
          </select>
        </div>
        <div className="md:col-span-12">
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-bold text-slate-700">
              Notification Message *
            </label>
            <span className="text-[10px] text-slate-400 font-mono tabular-nums">
              {body.length}/240
            </span>
          </div>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={2}
            maxLength={240}
            required
            placeholder="Write a concise message that shoppers will see inside the Notification Bell..."
            className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-[#2874F0]"
          />
        </div>
        <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">
            Synced live via Firestore <code className="font-mono text-slate-700">notifications</code> collection (`userId: &quot;broadcast&quot;`).
          </p>
          <button
            type="submit"
            disabled={!isMasterAdmin || sending || !title.trim() || !body.trim()}
            className="px-5 py-2.5 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5] disabled:opacity-50 transition inline-flex items-center gap-1.5 min-h-[40px]"
          >
            <Send className="w-3.5 h-3.5" />
            {sending ? 'Broadcasting...' : 'Push Offer Broadcast Now'}
          </button>
        </div>
      </form>

      {/* Sent Broadcast History */}
      <div className="pt-3 border-t border-slate-100">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2.5">
          Recent Live Broadcasts
        </h4>
        {broadcasts.length === 0 ? (
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
            No broadcast announcements sent yet. Use the composer above to push live offers to all Smart Basket shoppers.
          </div>
        ) : (
          <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
            {broadcasts.map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                      <Tag className="w-2.5 h-2.5" />
                      {item.type}
                    </span>
                    <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.body}</p>
                  <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {new Date(item.created_at).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!isMasterAdmin || deletingId === item.docId}
                  onClick={() => handleDelete(item)}
                  className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-40 transition shrink-0"
                  title="Delete broadcast"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
