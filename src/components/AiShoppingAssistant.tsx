import React, { useMemo, useRef, useState } from 'react';
import { Bot, Send, ShoppingCart, Sparkles, X } from 'lucide-react';
import { Category, Product, formatINR } from '../types';
import { AppLanguage, t } from '../utils/i18n';

interface AiChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  productIds?: number[];
  followUps?: string[];
  isError?: boolean;
}

interface AiShoppingAssistantProps {
  open: boolean;
  onClose: () => void;
  products: Product[];
  categories: Category[];
  lang: AppLanguage;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product) => void;
}

export const AiShoppingAssistant: React.FC<AiShoppingAssistantProps> = ({
  open,
  onClose,
  products,
  categories,
  lang,
  onSelectProduct,
  onAddToCart,
}) => {
  const [messages, setMessages] = useState<AiChatItem[]>([]);
  const [queryInput, setQueryInput] = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const categoryMap = useMemo(() => {
    const map = new Map<number, string>();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);

  const productById = useMemo(() => {
    const map = new Map<number, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  if (!open) return null;

  const quickPrompts =
    lang === 'hi'
      ? ['₹500 से कम में ग्रॉसरी दिखाएँ', 'बेस्ट डील्स और डिस्काउंट', 'टॉप रेटेड उत्पाद']
      : ['Under ₹500 grocery', 'Best discounted deals', 'Top rated in-stock items'];

  const handleAsk = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || loading) return;

    const userItem: AiChatItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: clean,
    };
    setMessages((prev) => [...prev, userItem]);
    setQueryInput('');
    setLoading(true);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);

    try {
      const compactCatalog = products.map((p) => ({
        id: p.id,
        name: p.name,
        category: categoryMap.get(p.cat_id) || 'General',
        price: p.price,
        mrp: p.mrp || p.price,
        stock: p.stock,
        rating: p.rating || 0,
        description: p.description,
      }));

      const resp = await fetch('/api/ai-shopping-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: clean,
          language: lang,
          catalog: compactCatalog,
        }),
      });
      const data = await resp.json();

      if (!resp.ok || !data.success) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            text:
              data.message ||
              (lang === 'hi'
                ? 'AI शॉपिंग असिस्टेंट अभी उपलब्ध नहीं है। कृपया थोड़ी देर बाद प्रयास करें।'
                : 'AI Shopping Assistant could not complete this request right now.'),
            isError: true,
          },
        ]);
      } else {
        // Strictly filter IDs against real Firestore products — never render invented items
        const verifiedIds = Array.isArray(data.recommendedProductIds)
          ? data.recommendedProductIds.filter((id: number) => productById.has(Number(id)))
          : [];

        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: String(data.reply || ''),
            productIds: verifiedIds,
            followUps: Array.isArray(data.suggestedFollowUps) ? data.suggestedFollowUps : [],
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text:
            lang === 'hi'
              ? 'नेटवर्क त्रुटि। कृपया इंटरनेट कनेक्शन जांचें।'
              : 'Network error while reaching AI Shopping Assistant.',
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg h-[85vh] sm:h-[620px] rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0F172A] to-[#2874F0] px-4 py-3.5 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-[#FFE500]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold truncate">{t(lang, 'aiAssistant')}</h2>
              <p className="text-[11px] text-blue-100 truncate">
                {lang === 'hi'
                  ? `सिर्फ Smart Basket के असली उत्पाद (${products.length} उपलब्ध)`
                  : `Grounded strictly in Smart Basket's ${products.length} live catalog items`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Chat History */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-[#F1F3F6]">
          {messages.length === 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0">
                  <Bot className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                    {lang === 'hi'
                      ? 'नमस्ते! मैं Smart Basket AI शॉपिंग असिस्टेंट हूँ।'
                      : 'Hi! Ask me to find real Smart Basket products by budget or category.'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'hi'
                      ? 'मैं केवल आपके स्टोर में उपलब्ध असली उत्पादों की ही सलाह देता हूँ।'
                      : 'I only recommend real items currently listed in Smart Basket — never fake products.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => handleAsk(qp)}
                    className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2874F0] text-[11px] font-bold transition"
                  >
                    {qp}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const recProducts = (msg.productIds || [])
              .map((id) => productById.get(id))
              .filter((p): p is Product => Boolean(p));

            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed shadow-2xs ${
                    isUser
                      ? 'bg-[#2874F0] text-white rounded-br-sm'
                      : msg.isError
                      ? 'bg-rose-50 text-rose-800 border border-rose-200 rounded-bl-sm'
                      : 'bg-white text-slate-900 border border-slate-200 rounded-bl-sm'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                </div>

                {/* Real Firestore Product Recommendation Cards */}
                {recProducts.length > 0 && (
                  <div className="w-full space-y-2">
                    {recProducts.map((prod) => (
                      <div
                        key={prod.id}
                        className="bg-white rounded-xl border border-slate-200 p-2.5 flex items-center gap-3 shadow-2xs"
                      >
                        <img
                          src={prod.image}
                          alt={prod.name}
                          className="w-14 h-14 rounded-lg object-cover bg-slate-100 shrink-0 cursor-pointer"
                          onClick={() => {
                            onClose();
                            onSelectProduct(prod);
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onSelectProduct(prod);
                            }}
                            className="text-left text-xs font-extrabold text-slate-900 hover:text-[#2874F0] line-clamp-1"
                          >
                            {prod.name}
                          </button>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                              {formatINR(prod.price)}
                            </span>
                            {prod.mrp && prod.mrp > prod.price && (
                              <span className="text-[10px] text-slate-400 line-through tabular-nums">
                                {formatINR(prod.mrp)}
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-bold ${
                                prod.stock > 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {prod.stock > 0 ? t(lang, 'inStock') : t(lang, 'outOfStock')}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={prod.stock <= 0}
                          onClick={() => onAddToCart(prod)}
                          className="px-2.5 py-2 rounded-lg bg-[#FB641B] hover:bg-[#e55a14] text-white text-[11px] font-bold disabled:opacity-40 transition inline-flex items-center gap-1 shrink-0"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          <span>{lang === 'hi' ? 'जोड़ें' : 'Add'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {msg.followUps && msg.followUps.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.followUps.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => handleAsk(f)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-[#2874F0] text-[11px] font-semibold text-[#2874F0] transition"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
              <Sparkles className="w-4 h-4 text-[#2874F0] animate-spin" />
              <span>
                {lang === 'hi'
                  ? 'Smart Basket उत्पाद खोज रहे हैं...'
                  : 'Searching live Smart Basket products...'}
              </span>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk(queryInput);
          }}
          className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder={
              lang === 'hi'
                ? 'उदा: "₹500 के अंदर ग्रॉसरी" या "बेस्ट हेडफ़ोन"...'
                : 'Try "under ₹500 grocery" or "best deal"...'
            }
            className="flex-1 h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm focus:bg-white focus:border-[#2874F0] outline-none"
          />
          <button
            type="submit"
            disabled={loading || !queryInput.trim()}
            className="h-10 px-4 rounded-xl bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold disabled:opacity-50 transition inline-flex items-center gap-1.5 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{lang === 'hi' ? 'पूछें' : 'Ask'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
