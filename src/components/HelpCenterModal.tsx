import React, { useEffect, useMemo, useState } from 'react';
import { submitSupportTicketFirestore } from '../services/firestoreService';
import {
  Order,
  SMART_BASKET_SUPPORT_PHONE,
  SMART_BASKET_SUPPORT_PHONE_RAW,
  SUPPORT_TICKET_CATEGORIES,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketStatus,
  User,
  formatINR,
} from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  currentUser: User | null;
  orders: Order[];
  tickets: SupportTicket[];
  initialOrderId?: number | null;
  onTicketCreated?: (ticket: SupportTicket) => void;
  onRequireLogin: () => void;
}

const HELP_FAQS: { id: string; question: string; answer: string; category: SupportTicketCategory }[] = [
  {
    id: 'delivery-speed',
    question: 'Where does Smart Basket deliver and how fast is delivery?',
    answer:
      'Smart Basket dispatches orders from our verified Main Fulfillment Hub and local partner stores. Express same-day or next-day delivery is available in primary local delivery zones, with 1–2 business day delivery across nearby serviceable postal codes.',
    category: 'Delivery Delay',
  },
  {
    id: 'delivery-otp',
    question: 'Why do I need a 4-digit Delivery OTP when my order arrives?',
    answer:
      'For doorstep security, every in-house Smart Basket delivery requires your unique 4-digit Delivery OTP shown in My Orders once the package is Out for Delivery. Share the OTP only when you physically receive your order.',
    category: 'Delivery Delay',
  },
  {
    id: 'returns-replacements',
    question: 'How do I request a return or replacement for a damaged or wrong item?',
    answer:
      'Open Account → My Orders, select your delivered order within 7 days of delivery, and tap Request Return/Replacement. You can also raise an order-linked complaint right here for priority assistance.',
    category: 'Return / Replacement Help',
  },
  {
    id: 'refund-timeline',
    question: 'When will I receive my Razorpay or COD refund?',
    answer:
      'Verified Razorpay online payment refunds are initiated back to your original payment method after approval and typically reflect within 3–5 business days. For COD orders, refund adjustments are coordinated directly by Smart Basket Support.',
    category: 'Refund / Payment Issue',
  },
  {
    id: 'cancel-order',
    question: 'Can I cancel my order before it is shipped?',
    answer:
      'Yes. Orders in Pending, Placed, Confirmed, Processing, or Packed status can be cancelled directly from My Orders before dispatch.',
    category: 'Order Cancellation',
  },
  {
    id: 'privacy-data',
    question: 'How is my phone number, address, and account data protected?',
    answer:
      'Your profile, saved delivery addresses, and complaint tickets are strictly private to your signed-in account and authorized Smart Basket support staff. Customer phone numbers and addresses are never publicly visible.',
    category: 'Other Inquiry',
  },
];

const TICKET_STEPS: SupportTicketStatus[] = ['Open', 'In Progress', 'Resolved'];

function getTicketStepIndex(status: SupportTicketStatus): number {
  if (status === 'Resolved') return 2;
  if (status === 'In Progress') return 1;
  return 0;
}

export const HelpCenterModal: React.FC<Props> = ({
  open,
  onClose,
  currentUser,
  orders,
  tickets,
  initialOrderId,
  onTicketCreated,
  onRequireLogin,
}) => {
  const [activeTab, setActiveTab] = useState<'faq' | 'raise' | 'history'>('faq');
  const [expandedFaqId, setExpandedFaqId] = useState<string>(HELP_FAQS[0].id);
  const [selectedOrderId, setSelectedOrderId] = useState<string>(
    initialOrderId ? String(initialOrderId) : orders[0]?.id ? String(orders[0].id) : ''
  );
  const [category, setCategory] = useState<SupportTicketCategory>(SUPPORT_TICKET_CATEGORIES[0]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    ticketNumber?: string;
  } | null>(null);

  // Ticket tracker filter & search
  const [ticketStatusFilter, setTicketStatusFilter] = useState<'All' | SupportTicketStatus>('All');
  const [ticketSearch, setTicketSearch] = useState('');
  const [copiedId, setCopiedId] = useState('');

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    if (initialOrderId) {
      setSelectedOrderId(String(initialOrderId));
      setActiveTab('raise');
    } else {
      setActiveTab('faq');
      if (orders[0]?.id && !selectedOrderId) {
        setSelectedOrderId(String(orders[0].id));
      }
    }
  }, [open, initialOrderId, orders]);

  const filteredTickets = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return tickets.filter((tkt) => {
      if (ticketStatusFilter !== 'All' && tkt.status !== ticketStatusFilter) return false;
      if (!q) return true;
      return (
        tkt.ticketNumber.toLowerCase().includes(q) ||
        tkt.subject.toLowerCase().includes(q) ||
        tkt.category.toLowerCase().includes(q) ||
        (tkt.orderId ? String(tkt.orderId).includes(q) : false)
      );
    });
  }, [tickets, ticketStatusFilter, ticketSearch]);

  if (!open) return null;

  const handleCopyText = (val: string, key: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(val).catch(() => {});
    }
    setCopiedId(key);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === key ? '' : prev));
    }, 1800);
  };

  const openComplaintWithCategory = (cat: SupportTicketCategory) => {
    setCategory(cat);
    setFeedback(null);
    setActiveTab('raise');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onClose();
      onRequireLogin();
      return;
    }
    setFeedback(null);
    setSubmitting(true);
    const linkedOrder = selectedOrderId
      ? orders.find((o) => String(o.id) === selectedOrderId) || null
      : null;

    const res = await submitSupportTicketFirestore({
      user: currentUser,
      order: linkedOrder,
      category,
      subject,
      message,
    });
    setSubmitting(false);

    if (res.success && res.ticket) {
      onTicketCreated?.(res.ticket);
      setSubject('');
      setMessage('');
      setTicketStatusFilter('All');
      setTicketSearch('');
      setFeedback({
        type: 'success',
        text: res.message,
        ticketNumber: res.ticket.ticketNumber,
      });
      setActiveTab('history');
    } else {
      setFeedback({ type: 'error', text: res.message });
    }
  };

  const whatsappHelpUrl = `https://wa.me/${SMART_BASKET_SUPPORT_PHONE_RAW}?text=${encodeURIComponent(
    `Hello Smart Basket Support, I need help with my account/order.${
      currentUser?.name ? ` Name: ${currentUser.name}.` : ''
    }`
  )}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#2874F0] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <i className="fa-solid fa-headset text-base text-[#FFE500]"></i>
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold leading-tight truncate">
                Help Center &amp; Contact Support
              </h2>
              <p className="text-[11px] text-blue-100 truncate">
                Smart Basket · Support {SMART_BASKET_SUPPORT_PHONE}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help center"
            className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center shrink-0 focus:outline-none focus:ring-2 focus:ring-white/60"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        {/* Direct Store Support Strip (Always Visible) */}
        <div className="px-4 sm:px-5 py-2.5 bg-blue-50/80 border-b border-blue-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <i className="fa-solid fa-phone-volume text-[#2874F0] shrink-0"></i>
            <span className="font-extrabold text-slate-900 tabular-nums">
              {SMART_BASKET_SUPPORT_PHONE}
            </span>
            <span className="text-slate-400 hidden sm:inline">·</span>
            <span className="text-[11px] text-slate-600 hidden sm:inline">9 AM – 9 PM IST</span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`tel:+${SMART_BASKET_SUPPORT_PHONE_RAW}`}
              className="px-2.5 min-h-[32px] rounded-md bg-white border border-blue-200 hover:bg-blue-50 text-[#2874F0] text-[11px] font-bold inline-flex items-center gap-1.5 transition"
            >
              <i className="fa-solid fa-phone text-[10px]"></i>
              <span>Call</span>
            </a>
            <a
              href={whatsappHelpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 min-h-[32px] rounded-md bg-[#25D366] hover:bg-[#1fb858] text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition"
            >
              <i className="fa-brands fa-whatsapp text-xs"></i>
              <span>WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => handleCopyText(SMART_BASKET_SUPPORT_PHONE, 'support-phone')}
              className="px-2.5 min-h-[32px] rounded-md bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 transition"
            >
              <i className={`fa-solid ${copiedId === 'support-phone' ? 'fa-check text-emerald-600' : 'fa-copy'} text-[10px]`}></i>
              <span>{copiedId === 'support-phone' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* 3 Mobile-Friendly Tabs: FAQs & Contact | Raise Complaint | Track Tickets */}
        <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('faq');
              setFeedback(null);
            }}
            className={`py-3 px-1.5 text-xs sm:text-sm font-bold border-b-2 transition ${
              activeTab === 'faq'
                ? 'bg-white text-[#2874F0] border-[#2874F0]'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            FAQs &amp; Info
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('raise');
              setFeedback(null);
            }}
            className={`py-3 px-1.5 text-xs sm:text-sm font-bold border-b-2 transition ${
              activeTab === 'raise'
                ? 'bg-white text-[#2874F0] border-[#2874F0]'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            Raise Complaint
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`py-3 px-1.5 text-xs sm:text-sm font-bold border-b-2 transition tabular-nums ${
              activeTab === 'history'
                ? 'bg-white text-[#2874F0] border-[#2874F0]'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            Track ({tickets.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {feedback && (
            <div
              className={`p-3.5 rounded-lg border text-xs font-semibold space-y-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              <div className="flex items-start gap-2">
                <i
                  className={`fa-solid mt-0.5 shrink-0 ${
                    feedback.type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation'
                  }`}
                ></i>
                <span>{feedback.text}</span>
              </div>
              {feedback.ticketNumber && (
                <div className="flex items-center justify-between gap-2 pl-5 pt-1">
                  <span className="font-mono font-extrabold text-emerald-900">
                    Reference ID: {feedback.ticketNumber}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyText(feedback.ticketNumber || '', 'feedback-tkt')}
                    className="px-2.5 py-1 rounded bg-white border border-emerald-300 text-emerald-800 text-[11px] font-bold hover:bg-emerald-100"
                  >
                    {copiedId === 'feedback-tkt' ? 'Copied' : 'Copy ID'}
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'faq' ? (
            <div className="space-y-4">
              {/* Quick Complaint Shortcuts */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Quick Order &amp; Complaint Help
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { label: 'Delivery Help', icon: 'fa-truck-fast', cat: 'Delivery Delay' as SupportTicketCategory },
                      { label: 'Return / Damage', icon: 'fa-rotate-left', cat: 'Return / Replacement Help' as SupportTicketCategory },
                      { label: 'Refund Issue', icon: 'fa-indian-rupee-sign', cat: 'Refund / Payment Issue' as SupportTicketCategory },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => openComplaintWithCategory(item.cat)}
                      className="min-h-[42px] px-3 py-2 rounded-lg bg-white border border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0] text-slate-800 text-xs font-bold flex items-center justify-center gap-2 transition"
                    >
                      <i className={`fa-solid ${item.icon} text-[#2874F0] text-xs`}></i>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* FAQs Accordion */}
              <div className="space-y-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Frequently Asked Questions
                </h3>
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 overflow-hidden bg-white">
                  {HELP_FAQS.map((faq) => {
                    const isOpen = expandedFaqId === faq.id;
                    return (
                      <div key={faq.id}>
                        <button
                          type="button"
                          onClick={() => setExpandedFaqId(isOpen ? '' : faq.id)}
                          aria-expanded={isOpen}
                          className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition"
                        >
                          <span className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                            {faq.question}
                          </span>
                          <i
                            className={`fa-solid fa-chevron-down text-xs text-slate-400 shrink-0 transition-transform ${
                              isOpen ? 'rotate-180 text-[#2874F0]' : ''
                            }`}
                          ></i>
                        </button>
                        {isOpen && (
                          <div className="px-4 pb-3.5 pt-0.5 text-xs text-slate-600 leading-relaxed space-y-2.5 bg-slate-50/50">
                            <p>{faq.answer}</p>
                            <button
                              type="button"
                              onClick={() => openComplaintWithCategory(faq.category)}
                              className="text-[#2874F0] font-bold hover:underline inline-flex items-center gap-1"
                            >
                              <span>Still need help? Raise a ticket</span>
                              <i className="fa-solid fa-arrow-right text-[10px]"></i>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Store Contact Details Card */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-1.5 text-xs text-slate-600 bg-white">
                <p className="font-extrabold text-slate-900">Smart Basket Customer Care</p>
                <p>
                  Phone &amp; WhatsApp:{' '}
                  <span className="font-bold text-slate-900 tabular-nums">
                    {SMART_BASKET_SUPPORT_PHONE}
                  </span>
                </p>
                <p>Hub Address: Main Fulfillment Hub · Your City &amp; Local Delivery Zones</p>
                <p>Support Hours: Monday – Sunday, 9:00 AM – 9:00 PM</p>
              </div>
            </div>
          ) : activeTab === 'raise' ? (
            !currentUser ? (
              <div className="py-8 text-center space-y-3">
                <i className="fa-solid fa-user-lock text-3xl text-slate-300"></i>
                <p className="text-sm font-bold text-slate-800">
                  Please sign in to raise a complaint ticket
                </p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                  Sign in so we can link your complaint to your order, generate a unique SB-TKT reference ID, and keep your ticket private.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequireLogin();
                  }}
                  className="px-5 h-10 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5]"
                >
                  Login / Sign Up
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Link to Your Order (Recommended for Delivery / Return / Refund)
                  </label>
                  <select
                    value={selectedOrderId}
                    onChange={(e) => setSelectedOrderId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  >
                    <option value="">General Account / Non-Order Issue</option>
                    {orders.map((ord) => (
                      <option key={ord.docId || ord.id} value={String(ord.id)}>
                        Order #{ord.id} — {formatINR(ord.total_amount)} ({ord.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Complaint Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as SupportTicketCategory)}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  >
                    {SUPPORT_TICKET_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Subject *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={160}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g., Delayed delivery, missing item, or refund status"
                    className="w-full h-10 px-3.5 rounded-lg bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Describe Your Issue *
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {message.length}/1500
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    required
                    minLength={10}
                    maxLength={1500}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share full details (item name, delivery issue, or refund reference) so Smart Basket Support can resolve it quickly..."
                    className="w-full p-3 rounded-lg bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                </div>

                <p className="text-[11px] text-slate-500">
                  A unique <span className="font-mono font-bold text-slate-700">SB-TKT-XXXXXX</span> complaint reference ID will be generated and saved privately to your account.
                </p>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 rounded-lg bg-[#FB641B] hover:bg-[#e55812] disabled:opacity-60 text-white text-sm font-extrabold transition flex items-center justify-center gap-2"
                >
                  <i className="fa-solid fa-paper-plane text-xs"></i>
                  <span>{submitting ? 'Submitting Complaint...' : 'Submit Complaint Ticket'}</span>
                </button>
              </form>
            )
          ) : !currentUser ? (
            <div className="py-8 text-center space-y-3">
              <i className="fa-solid fa-ticket text-3xl text-slate-300"></i>
              <p className="text-sm font-bold text-slate-800">Sign in to track your tickets</p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireLogin();
                }}
                className="px-5 h-10 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5]"
              >
                Login / Sign Up
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Filter & Search Bar */}
              {tickets.length > 0 && (
                <div className="space-y-2.5">
                  <div className="relative">
                    <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3 top-3"></i>
                    <input
                      type="text"
                      value={ticketSearch}
                      onChange={(e) => setTicketSearch(e.target.value)}
                      placeholder="Search by SB-TKT-XXXXXX, Order #, or subject..."
                      className="w-full h-9 pl-8 pr-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['All', 'Open', 'In Progress', 'Resolved'] as const).map((st) => {
                      const count =
                        st === 'All'
                          ? tickets.length
                          : tickets.filter((t) => t.status === st).length;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setTicketStatusFilter(st)}
                          className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold border transition tabular-nums ${
                            ticketStatusFilter === st
                              ? 'bg-[#2874F0] text-white border-[#2874F0]'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {st} ({count})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredTickets.length === 0 ? (
                <div className="py-10 text-center space-y-2.5">
                  <i className="fa-solid fa-ticket text-3xl text-slate-300"></i>
                  <p className="text-sm font-bold text-slate-700">
                    {tickets.length === 0 ? 'No complaint tickets yet' : 'No tickets match your filter'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {tickets.length === 0
                      ? 'Need help with delivery, return, or refund? Raise a complaint to get an SB-TKT reference ID.'
                      : 'Try clearing your search or selecting All statuses.'}
                  </p>
                  {tickets.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('raise')}
                      className="px-4 h-9 rounded-lg bg-[#2874F0] text-white text-xs font-bold hover:bg-[#1e60d5]"
                    >
                      Raise Complaint
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredTickets.map((tkt) => {
                    const stepIdx = getTicketStepIndex(tkt.status);
                    const key = tkt.docId || tkt.id;
                    return (
                      <div
                        key={key}
                        className="rounded-xl border border-slate-200 p-4 space-y-3 bg-white"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs flex-wrap">
                            <span className="font-mono font-extrabold text-slate-900">
                              {tkt.ticketNumber}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyText(tkt.ticketNumber, key)}
                              aria-label={`Copy ${tkt.ticketNumber}`}
                              className="text-[11px] font-bold text-[#2874F0] hover:underline"
                            >
                              {copiedId === key ? 'Copied' : 'Copy'}
                            </button>
                            {tkt.orderId && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="text-[11px] font-mono text-slate-700 font-bold">
                                  Order #{tkt.orderId}
                                </span>
                              </>
                            )}
                          </div>
                          <span
                            className={`text-xs font-extrabold ${
                              tkt.status === 'Resolved'
                                ? 'text-[#2E7D32]'
                                : tkt.status === 'In Progress'
                                ? 'text-[#2874F0]'
                                : 'text-amber-700'
                            }`}
                          >
                            {tkt.status}
                          </span>
                        </div>

                        {/* 3-Step Status Tracker: Open -> In Progress -> Resolved */}
                        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                          {TICKET_STEPS.map((step, idx) => {
                            const reached = idx <= stepIdx;
                            return (
                              <div key={step} className="space-y-1">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    reached
                                      ? tkt.status === 'Resolved'
                                        ? 'bg-emerald-500'
                                        : 'bg-[#2874F0]'
                                      : 'bg-slate-200'
                                  }`}
                                />
                                <p
                                  className={`text-[10px] font-bold ${
                                    reached ? 'text-slate-800' : 'text-slate-400'
                                  }`}
                                >
                                  {step}
                                </p>
                              </div>
                            );
                          })}
                        </div>

                        <div>
                          <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                            {tkt.subject}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {tkt.category} ·{' '}
                            {new Date(tkt.created_at).toLocaleString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 rounded-lg border border-slate-100 p-2.5">
                          {tkt.message}
                        </p>

                        {tkt.adminReply && (
                          <div className="rounded-lg bg-emerald-50/80 border border-emerald-200 p-3 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <p className="text-[11px] font-extrabold text-[#2E7D32] flex items-center gap-1.5">
                                <i className="fa-solid fa-reply"></i>
                                <span>Smart Basket Support Reply</span>
                              </p>
                              {(tkt.resolvedAt || tkt.repliedAt) && (
                                <span className="text-[10px] text-emerald-700">
                                  {new Date(tkt.resolvedAt || tkt.repliedAt || '').toLocaleString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              )}
                            </div>
                            <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                              {tkt.adminReply}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
