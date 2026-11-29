import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  answerProductQuestionFirestore,
  markSupportChatReadFirestore,
  sendSupportChatMessageFirestore,
  subscribeAllSupportChatsFirestore,
  updateSupportTicketFirestore,
} from '../services/firestoreService';
import {
  ProductQuestion,
  SupportChatThread,
  SupportTicket,
  SupportTicketStatus,
} from '../types';

interface Props {
  tickets: SupportTicket[];
  questions: ProductQuestion[];
  adminName: string;
  onTicketUpdated: (ticket: SupportTicket) => void;
  onQuestionAnswered: (question: ProductQuestion) => void;
  showModal: (opts: {
    title: string;
    message: string;
    type?: 'info' | 'success' | 'error';
  }) => void;
}

export const AdminSupportPanel: React.FC<Props> = ({
  tickets,
  questions,
  adminName,
  onTicketUpdated,
  onQuestionAnswered,
  showModal,
}) => {
  const [section, setSection] = useState<'chat' | 'tickets' | 'qa'>('chat');
  const [statusFilter, setStatusFilter] = useState<'All' | SupportTicketStatus>('All');
  const [ticketQuery, setTicketQuery] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [qaReplyDrafts, setQaReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string>('');

  // Real-time Customer Live Chat Threads (Firestore support_chats)
  const [chatThreads, setChatThreads] = useState<SupportChatThread[]>([]);
  const [selectedChatUserId, setSelectedChatUserId] = useState<string>('');
  const [chatReplyText, setChatReplyText] = useState<string>('');
  const [chatSending, setChatSending] = useState<boolean>(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = subscribeAllSupportChatsFirestore((threads) => {
      setChatThreads(threads);
      setSelectedChatUserId((prev) => {
        if (prev && threads.some((t) => t.userId === prev)) return prev;
        return threads[0]?.userId || '';
      });
    });
    return () => unsub();
  }, []);

  const activeChatThread = useMemo(
    () => chatThreads.find((t) => t.userId === selectedChatUserId) || null,
    [chatThreads, selectedChatUserId]
  );

  const unreadChatCount = useMemo(
    () => chatThreads.reduce((sum, t) => sum + (t.unreadByAdmin || 0), 0),
    [chatThreads]
  );

  useEffect(() => {
    if (section === 'chat' && activeChatThread && activeChatThread.unreadByAdmin > 0) {
      void markSupportChatReadFirestore(activeChatThread.userId, 'admin');
    }
  }, [section, activeChatThread]);

  useEffect(() => {
    if (section === 'chat' && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [section, activeChatThread?.messages.length]);

  const openTicketCount = useMemo(
    () => tickets.filter((t) => t.status !== 'Resolved').length,
    [tickets]
  );
  const unansweredQaCount = useMemo(
    () => questions.filter((q) => !q.answer).length,
    [questions]
  );

  const filteredTickets = useMemo(() => {
    const q = ticketQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q) ||
        t.customerEmail.toLowerCase().includes(q) ||
        t.customerPhone.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.orderId ? String(t.orderId).includes(q) : false)
      );
    });
  }, [tickets, statusFilter, ticketQuery]);

  const handleSendChatReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChatThread || !chatReplyText.trim() || chatSending) return;
    setChatSending(true);
    const res = await sendSupportChatMessageFirestore({
      threadUserId: activeChatThread.userId,
      customerName: activeChatThread.customerName,
      customerEmail: activeChatThread.customerEmail,
      customerPhone: activeChatThread.customerPhone,
      orderId: activeChatThread.orderId,
      senderRole: 'admin',
      senderName: adminName || 'Smart Basket Support',
      text: chatReplyText.trim(),
    });
    setChatSending(false);
    if (res.success) {
      setChatReplyText('');
    } else {
      showModal({ title: 'Chat Error', message: res.message, type: 'error' });
    }
  };

  const handleUpdateTicket = async (
    ticket: SupportTicket,
    nextStatus: SupportTicketStatus
  ) => {
    const key = ticket.docId || ticket.id;
    const reply = (replyDrafts[key] ?? ticket.adminReply ?? '').trim();
    setBusyId(key);
    const res = await updateSupportTicketFirestore({
      ticket,
      status: nextStatus,
      adminReply: reply,
      repliedBy: adminName || 'Smart Basket Master Admin',
    });
    setBusyId('');
    if (res.success && res.ticket) {
      onTicketUpdated(res.ticket);
      showModal({ title: 'Ticket Updated', message: res.message, type: 'success' });
    } else {
      showModal({ title: 'Error', message: res.message, type: 'error' });
    }
  };

  const handleAnswerQuestion = async (q: ProductQuestion) => {
    const key = q.docId || q.id;
    const answerText = (qaReplyDrafts[key] ?? q.answer ?? '').trim();
    if (answerText.length < 3) {
      showModal({
        title: 'Answer Required',
        message: 'Please enter a helpful answer before publishing.',
        type: 'error',
      });
      return;
    }
    setBusyId(key);
    const res = await answerProductQuestionFirestore({
      question: q,
      answer: answerText,
      answeredBy: adminName || 'Smart Basket Admin',
      answeredRole: 'Admin',
    });
    setBusyId('');
    if (res.success && res.item) {
      onQuestionAnswered(res.item);
      showModal({ title: 'Answer Published', message: res.message, type: 'success' });
    } else {
      showModal({ title: 'Error', message: res.message, type: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Customer Live Chat, Help Desk &amp; Q&amp;A
          </h1>
          <p className="text-xs text-slate-500">
            Reply to customers in real time via Firestore Live Chat, resolve support tickets, and answer product Q&amp;A
          </p>
        </div>
        <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-slate-200/80 gap-1">
          <button
            type="button"
            onClick={() => setSection('chat')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition whitespace-nowrap inline-flex items-center gap-1.5 ${
              section === 'chat'
                ? 'bg-white text-[#2874F0] shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <i className="fa-solid fa-comments text-[11px]"></i>
            <span>Live Chat ({chatThreads.length})</span>
            {unreadChatCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tabular-nums">
                {unreadChatCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSection('tickets')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition whitespace-nowrap ${
              section === 'tickets'
                ? 'bg-white text-[#2874F0] shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Support Tickets ({openTicketCount} open)
          </button>
          <button
            type="button"
            onClick={() => setSection('qa')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition whitespace-nowrap ${
              section === 'qa'
                ? 'bg-white text-[#2874F0] shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Product Q&amp;A ({unansweredQaCount} pending)
          </button>
        </div>
      </div>

      {section === 'chat' ? (
        chatThreads.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
            <i className="fa-solid fa-comments text-3xl text-slate-300"></i>
            <p className="text-sm font-bold text-slate-700">No live customer chats yet</p>
            <p className="text-xs text-slate-500">
              When customers message Smart Basket Live Support from the storefront or Account page, conversations appear here in real time.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Thread List */}
            <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col max-h-[540px]">
              <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                <p className="text-xs font-extrabold text-slate-800">
                  Customer Conversations ({chatThreads.length})
                </p>
              </div>
              <div className="divide-y divide-slate-100 overflow-y-auto flex-1">
                {chatThreads.map((thread) => {
                  const isSelected = thread.userId === activeChatThread?.userId;
                  return (
                    <button
                      key={thread.userId}
                      type="button"
                      onClick={() => setSelectedChatUserId(thread.userId)}
                      className={`w-full text-left px-4 py-3 transition flex items-start justify-between gap-2 ${
                        isSelected ? 'bg-blue-50 border-l-4 border-l-[#2874F0]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-extrabold text-slate-900 truncate">
                            {thread.customerName}
                          </p>
                          {thread.orderId && (
                            <span className="text-[10px] font-mono font-bold text-[#2874F0]">
                              #{thread.orderId}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {thread.lastSenderRole === 'admin' ? 'You: ' : ''}
                          {thread.lastMessage || 'Started conversation'}
                        </p>
                        <p className="text-[10px] text-slate-400 mt-1">
                          {new Date(thread.updatedAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                      {thread.unreadByAdmin > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tabular-nums shrink-0">
                          {thread.unreadByAdmin}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Chat Pane */}
            <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col h-[540px]">
              {activeChatThread ? (
                <>
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-slate-900 truncate">
                        {activeChatThread.customerName}
                      </h3>
                      <p className="text-[11px] text-slate-500 truncate">
                        {[
                          activeChatThread.customerEmail,
                          activeChatThread.customerPhone ? `+91 ${activeChatThread.customerPhone}` : '',
                          activeChatThread.orderId ? `Order #${activeChatThread.orderId}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Smart Basket Customer'}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold uppercase tracking-wide">
                      Firestore Live Sync
                    </span>
                  </div>

                  <div
                    ref={chatScrollRef}
                    className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50/70"
                  >
                    {activeChatThread.messages.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-8">
                        No messages yet in this thread.
                      </p>
                    ) : (
                      activeChatThread.messages.map((msg) => {
                        const isAdminMsg = msg.senderRole === 'admin';
                        return (
                          <div
                            key={msg.id}
                            className={`flex ${isAdminMsg ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs ${
                                isAdminMsg
                                  ? 'bg-[#2874F0] text-white rounded-br-sm'
                                  : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                              }`}
                            >
                              <p className="text-[10px] font-bold opacity-80 mb-0.5">
                                {msg.senderName}
                              </p>
                              <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                              <p className="text-[9px] opacity-70 mt-1 text-right">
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
                  </div>

                  <form
                    onSubmit={handleSendChatReply}
                    className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={chatReplyText}
                      onChange={(e) => setChatReplyText(e.target.value)}
                      placeholder="Reply to customer in real time..."
                      className="flex-1 h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={chatSending || !chatReplyText.trim()}
                      className="h-10 px-4 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold disabled:opacity-50 transition inline-flex items-center gap-1.5"
                    >
                      <i className="fa-solid fa-paper-plane text-[11px]"></i>
                      <span>{chatSending ? 'Sending...' : 'Send Reply'}</span>
                    </button>
                  </form>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                  Select a customer chat thread to view and reply.
                </div>
              )}
            </div>
          </div>
        )
      ) : section === 'tickets' ? (
        <div className="space-y-4">
          {/* Filter & Search Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {(['All', 'Open', 'In Progress', 'Resolved'] as const).map((st) => {
                const count =
                  st === 'All'
                    ? tickets.length
                    : tickets.filter((t) => t.status === st).length;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition tabular-nums ${
                      statusFilter === st
                        ? 'bg-[#2874F0] text-white border-[#2874F0]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {st} ({count})
                  </button>
                );
              })}
            </div>
            <div className="relative w-full sm:w-64">
              <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3 top-3"></i>
              <input
                type="text"
                value={ticketQuery}
                onChange={(e) => setTicketQuery(e.target.value)}
                placeholder="Search SB-TKT-..., Order #, customer..."
                className="w-full h-9 pl-8 pr-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 focus:border-[#2874F0] focus:outline-none"
              />
            </div>
          </div>

          {filteredTickets.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
              <i className="fa-solid fa-headset text-3xl text-slate-300"></i>
              <p className="text-sm font-bold text-slate-700">No support tickets found</p>
              <p className="text-xs text-slate-500">
                Customer complaints submitted from the Help Center (SB-TKT-XXXXXX) appear here in real time.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTickets.map((tkt) => {
                const key = tkt.docId || tkt.id;
                const draft = replyDrafts[key] ?? tkt.adminReply ?? '';
                const isBusy = busyId === key;
                return (
                  <div
                    key={key}
                    className="bg-white rounded-xl border border-slate-200/90 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-extrabold text-slate-900">
                            {tkt.ticketNumber}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-bold text-[#2874F0]">{tkt.category}</span>
                          {tkt.orderId && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="font-mono font-bold text-slate-700">
                                Order #{tkt.orderId}
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="text-sm font-extrabold text-slate-900">{tkt.subject}</h3>
                        <p className="text-[11px] text-slate-500">
                          {tkt.customerName}
                          {tkt.customerEmail ? ` · ${tkt.customerEmail}` : ''}
                          {tkt.customerPhone ? ` · +91 ${tkt.customerPhone}` : ''} ·{' '}
                          {new Date(tkt.created_at).toLocaleString('en-IN')}
                        </p>
                      </div>

                      <span
                        className={`text-xs font-extrabold shrink-0 ${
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

                    <p className="text-xs sm:text-sm text-slate-700 bg-slate-50 rounded-lg border border-slate-100 p-3 leading-relaxed">
                      {tkt.message}
                    </p>

                    {(tkt.repliedBy || tkt.resolvedAt) && (
                      <p className="text-[11px] text-slate-500">
                        {tkt.repliedBy ? `Last updated by ${tkt.repliedBy}` : 'Updated'}
                        {tkt.resolvedAt
                          ? ` · Resolved ${new Date(tkt.resolvedAt).toLocaleString('en-IN')}`
                          : tkt.repliedAt
                          ? ` · ${new Date(tkt.repliedAt).toLocaleString('en-IN')}`
                          : ''}
                      </p>
                    )}

                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-slate-600">
                        Admin Resolution Note / Reply to Customer
                      </label>
                      <textarea
                        rows={2}
                        value={draft}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Write resolution update for the customer (sent with in-app notification)..."
                        className="w-full p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {tkt.status === 'Resolved' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleUpdateTicket(tkt, 'Open')}
                            className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold disabled:opacity-50 transition"
                          >
                            Reopen
                          </button>
                        )}
                        {tkt.status !== 'In Progress' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleUpdateTicket(tkt, 'In Progress')}
                            className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2874F0] text-xs font-bold disabled:opacity-50 transition"
                          >
                            Mark In Progress
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateTicket(tkt, 'Resolved')}
                          className="px-3.5 py-1.5 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50 transition inline-flex items-center gap-1.5"
                        >
                          <i className="fa-solid fa-check text-[10px]"></i>
                          <span>{tkt.status === 'Resolved' ? 'Update Reply' : 'Resolve Ticket'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : questions.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
          <i className="fa-solid fa-circle-question text-3xl text-slate-300"></i>
          <p className="text-sm font-bold text-slate-700">No buyer questions yet</p>
          <p className="text-xs text-slate-500">
            Questions posted by buyers on Product Details pages appear here for instant answers.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {questions.map((q) => {
            const key = q.docId || q.id;
            const draft = qaReplyDrafts[key] ?? q.answer ?? '';
            const isBusy = busyId === key;
            return (
              <div
                key={key}
                className="bg-white rounded-xl border border-slate-200/90 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#2874F0] truncate">
                    {q.productName || `Product #${q.productId}`}
                  </span>
                  <span
                    className={`font-extrabold ${
                      q.answer ? 'text-[#2E7D32]' : 'text-amber-700'
                    }`}
                  >
                    {q.answer ? 'Answered' : 'Awaiting Reply'}
                  </span>
                </div>
                <p className="text-sm font-bold text-slate-900">Q: {q.question}</p>
                <p className="text-[11px] text-slate-500">
                  Asked by {q.userName} ·{' '}
                  {new Date(q.created_at).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </p>
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) =>
                      setQaReplyDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                    placeholder="Type official Admin answer..."
                    className="flex-1 h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleAnswerQuestion(q)}
                    className="px-4 h-9 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold disabled:opacity-50 transition whitespace-nowrap"
                  >
                    {q.answer ? 'Update Answer' : 'Post Answer'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

