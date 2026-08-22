import { useState, useRef, useEffect, type FormEvent } from "react";
import { chatApi } from "../../api/chatApi";
import type { ChatSource } from "../../types/chat";

// =====================================================
// ICONS
// =====================================================
interface IconProps {
  size?: number;
  strokeWidth?: number;
  color?: string;
  style?: React.CSSProperties;
}

function Send({ size = 16, strokeWidth = 2, color = "currentColor", style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color}
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  );
}

function Loader2({ size = 16, strokeWidth = 2, color = "currentColor", style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color}
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      style={{ animation: "spin 1s linear infinite", ...style }}>
      <circle cx="12" cy="12" r="10" opacity="0.25" />
      <path d="M22 12a10 10 0 0 0-10-10" />
    </svg>
  );
}

function FileIcon({ size = 12, strokeWidth = 2, color = "currentColor", style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color}
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

const loaderStyle = document.createElement("style");
loaderStyle.textContent = `@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes popIn { from { opacity: 0; transform: translateY(-4px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }`;
if (!document.head?.contains(loaderStyle)) {
  document.head?.appendChild(loaderStyle);
}

// =====================================================
// TYPES
// =====================================================
interface Message {
  role: "user" | "bot";
  text: string;
  sources?: ChatSource[];
}

interface CitationKey {
  messageIndex: number;
  sourceIndex: number;
}

const QUICK_TOPICS = [
  { label: "Leave Policy", section: "§4" },
  { label: "Remote Work Policy", section: "§10" },
  { label: "Resignation Policy", section: "§7" },
  { label: "Compensation Policy", section: "§11" },
  { label: "Confidentiality Policy", section: "§9" },
];

function keyOf(k: CitationKey) {
  return `${k.messageIndex}-${k.sourceIndex}`;
}

function confidenceColor(score: number) {
  if (score >= 0.55) return { fg: "#1E7A4C", bg: "#E7F5EC", ring: "#BFE6CE" };
  if (score >= 0.35) return { fg: "#8A6D1D", bg: "#FBF6E9", ring: "#EEE2B0" };
  return { fg: "#A23B3B", bg: "#FBEAEA", ring: "#F0C6C6" };
}

export default function HRAssistChat() {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "bot",
      text: "Hi, I'm HR Assist. Ask me anything about leave, remote work, compensation, or company policy — I'll answer straight from the HR handbook.",
      sources: [],
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<CitationKey | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  // Close popover on outside click
  useEffect(() => {
    if (!activeCitation) return;
    function handleClick(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-citation-root]")) {
        setActiveCitation(null);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [activeCitation]);

  function toggleCitation(k: CitationKey) {
    setActiveCitation((prev) => (prev && keyOf(prev) === keyOf(k) ? null : k));
  }

  async function sendMessage(text: string) {
    const question = text.trim();
    if (!question || loading) return;

    setActiveCitation(null);
    setMessages((m) => [...m, { role: "user", text: question }]);
    setInput("");
    setLoading(true);
    setError(null);

    try {
      const res = await chatApi.sendMessage(question);
      const data = res.data;

      if (data.success) {
        setMessages((m) => [
          ...m,
          { role: "bot", text: data.reply || "", sources: data.sources || [] },
        ]);
      } else {
        setError(data.error || "Something went wrong.");
        setMessages((m) => [
          ...m,
          { role: "bot", text: "I couldn't reach the HR documents just now. Please try again.", sources: [] },
        ]);
      }
    } catch (err) {
      setError("Couldn't connect to the HR assistant backend.");
      setMessages((m) => [
        ...m,
        { role: "bot", text: "I couldn't connect to the server. Check that the backend is running.", sources: [] },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    sendMessage(input);
  }

  return (
    <div ref={rootRef} style={styles.page}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@500&display=swap');
        * { box-sizing: border-box; }
        @keyframes riseIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @media (prefers-reduced-motion: reduce) {
          .msg-in, .citation-popover { animation: none !important; }
        }
        .msg-in { animation: riseIn 0.28s ease-out; }
        .citation-popover { animation: popIn 0.14s ease-out; transform-origin: top left; }
        .topic-chip:hover { border-color: #C9A227; color: #1B2A4A; }
        .send-btn:hover:not(:disabled) { background: #24365e; }
        .citation-badge:hover { background: #1B2A4A; color: #F2C94C; border-color: #1B2A4A; }
        .citation-badge.active { background: #1B2A4A; color: #F2C94C; border-color: #1B2A4A; }
        .send-btn:focus-visible, .topic-chip:focus-visible, .composer-input:focus-visible, .citation-badge:focus-visible {
          outline: 2px solid #C9A227; outline-offset: 2px;
        }
        .dot { animation: bounce 1.1s infinite ease-in-out; }
        .dot:nth-child(2) { animation-delay: 0.15s; }
        .dot:nth-child(3) { animation-delay: 0.3s; }
        @keyframes bounce { 0%, 60%, 100% { transform: translateY(0); opacity: 0.4; } 30% { transform: translateY(-4px); opacity: 1; } }
        .chat-scroll::-webkit-scrollbar { width: 8px; }
        .chat-scroll::-webkit-scrollbar-thumb { background: #D9DEE7; border-radius: 8px; }
      `}</style>

      {/* Sidebar */}
      <aside style={styles.sidebar}>
        <div style={styles.badge}>
          <div style={styles.badgeStripe} />
          <div style={styles.badgeInner}>
            <span style={styles.badgeMark}>HR</span>
            <div>
              <div style={styles.wordmark}>HR Assistant</div>
              <div style={styles.tagline}>Policy, answered</div>
            </div>
          </div>
        </div>

        <div style={styles.sidebarSection}>
          <div style={styles.sidebarLabel}>Browse by section</div>
          <div style={styles.chipList}>
            {QUICK_TOPICS.map((t) => (
              <button
                key={t.label}
                className="topic-chip"
                style={styles.chip}
                onClick={() => sendMessage(`What is ${t.label.toLowerCase()}?`)}
              >
                <span style={styles.chipSection}>{t.section}</span>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div style={styles.sidebarFoot}>
          Answers are generated from your organization's HR handbook only. When in doubt, confirm with your HR representative.
        </div>
      </aside>

      {/* Main chat panel */}
      <main style={styles.main}>
        <header style={styles.header}>
          <div>
            <div style={styles.headerTitle}>Ask HR Assistant</div>
            <div style={styles.headerSub}>Answers sourced directly from company policy documents</div>
          </div>
          {error && <div style={styles.errorPill}>Connection issue</div>}
        </header>

        <div className="chat-scroll" ref={scrollRef} style={styles.chatArea}>
          {messages.map((m, i) => (
            <div key={i} className="msg-in" style={{ ...styles.row, justifyContent: m.role === "user" ? "flex-end" : "flex-start" }}>
              {m.role === "bot" && <div style={styles.avatar}>HR</div>}

              <div style={styles.messageCol}>
                <div style={m.role === "user" ? styles.userBubble : styles.botBubbleWrap}>
                  {m.role === "bot" && <div style={styles.botTab} />}
                  <div style={m.role === "user" ? {} : styles.botBubble}>
                    <MessageText text={m.text} />
                  </div>
                </div>

                {m.role === "bot" && m.sources && m.sources.length > 0 && (
                  <CitationRow
                    sources={m.sources}
                    messageIndex={i}
                    active={activeCitation}
                    onToggle={toggleCitation}
                  />
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="msg-in" style={{ ...styles.row, justifyContent: "flex-start" }}>
              <div style={styles.avatar}>HR</div>
              <div style={styles.botBubbleWrap}>
                <div style={styles.botTab} />
                <div style={{ ...styles.botBubble, display: "flex", gap: 5, alignItems: "center" }}>
                  <span className="dot" style={styles.typingDot} />
                  <span className="dot" style={styles.typingDot} />
                  <span className="dot" style={styles.typingDot} />
                </div>
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} style={styles.composer}>
          <input
            className="composer-input"
            style={styles.input}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about leave, remote work, benefits…"
            disabled={loading}
          />
          <button
            type="submit"
            className="send-btn"
            style={{ ...styles.sendBtn, opacity: loading || !input.trim() ? 0.5 : 1 }}
            disabled={loading || !input.trim()}
          >
            {loading ? <Loader2 size={16} /> : <Send size={16} />}
          </button>
        </form>
      </main>
    </div>
  );
}

// =====================================================
// CITATIONS — numbered badges + anchored popover
// =====================================================
function CitationRow({
  sources,
  messageIndex,
  active,
  onToggle,
}: {
  sources: ChatSource[];
  messageIndex: number;
  active: CitationKey | null;
  onToggle: (k: CitationKey) => void;
}) {
  return (
    <div data-citation-root style={styles.citationWrap}>
      <span style={styles.citationLabel}>Sources</span>
      {sources.map((s, si) => {
        const k: CitationKey = { messageIndex, sourceIndex: si };
        const isOpen = !!active && keyOf(active) === keyOf(k);
        return (
          <div key={si} style={styles.citationAnchor}>
            <button
              type="button"
              className={`citation-badge${isOpen ? " active" : ""}`}
              style={styles.citationBadge}
              onClick={() => onToggle(k)}
              aria-expanded={isOpen}
              aria-label={`Source ${si + 1}: ${s.source}, page ${s.page}`}
            >
              {si + 1}
            </button>
            {isOpen && <CitationPopover source={s} />}
          </div>
        );
      })}
    </div>
  );
}

function CitationPopover({ source }: { source: ChatSource }) {
  const conf = confidenceColor(source.score);
  return (
    <div className="citation-popover" style={styles.popover}>
      <div style={styles.popoverHeader}>
        <FileIcon size={13} color="#8A6D1D" style={{ flexShrink: 0 }} />
        <span style={styles.popoverFilename} title={source.source}>
          {source.source}
        </span>
      </div>
      <div style={styles.popoverMetaRow}>
        <span style={styles.popoverPage}>Page {source.page}</span>
        <span style={{ ...styles.popoverScore, color: conf.fg, background: conf.bg, borderColor: conf.ring }}>
          {Math.round(source.score * 100)}% match
        </span>
      </div>
      <div style={styles.popoverContent}>{source.content}</div>
    </div>
  );
}

// =====================================================
// ANSWER PARSING — splits "### Topic: X • bullet • bullet"
// into structured headings + lists (backend sends no real
// line breaks, only ### and •/* markers)
// =====================================================
interface AnswerBlock {
  intro?: string;
  heading?: string;
  items: string[];
}

// Drop-in replacement for the parseAnswer logic in HRAssistChat.tsx.
// Fixes: literal "###" leaking into the UI when the reply doesn't use the
// exact "### Topic:" prefix, and the question getting fused into the
// heading text when it does.
 
interface AnswerBlock {
  intro?: string;
  heading?: string;
  items: string[];
}
 
function normalizeBullets(text: string) {
  return text
    .replace(/\r\n/g, "\n")
    // normalize "* " or "•" bullet markers (start of line) to a single form
    .replace(/^[ \t]*[*•][ \t]*/gm, "• ");
}
 
export function parseAnswer(raw: string): AnswerBlock[] {
  const text = normalizeBullets(raw).trim();
  if (!text) return [{ items: [] }];
 
  // Split on ANY markdown heading marker (#, ##, ### ...), not just "###".
  // This is the key fix: previously only the literal "### Topic:" string
  // was recognized, so "### Compensation & Benefits" (no "Topic:" prefix)
  // fell through unparsed and rendered as raw text, "###" included.
  const chunks = text
    .split(/(?:^|\n)#{1,6}\s*/g)
    .map((c) => c.trim())
    .filter(Boolean);
 
  if (chunks.length === 0) return [{ intro: text, items: [] }];
 
  const blocks: AnswerBlock[] = [];
 
  for (const chunk of chunks) {
    let content = chunk;
 
    // Strip a leading "Topic: <echoed question>" preamble as its own step,
    // instead of letting it fuse with the next line into one heading
    // string (previously produced "What is leave policy? Leave Policy").
    const topicMatch = content.match(/^Topic:\s*.*?(?:\n\s*\n|\n|$)/i);
    if (topicMatch) {
      content = content.slice(topicMatch[0].length).trim();
    }
    if (!content) continue;
 
    const lines = content.split("\n").map((l) => l.trim()).filter(Boolean);
    const firstIsBullet = lines[0]?.startsWith("•");
 
    const heading = firstIsBullet ? undefined : lines[0];
    const itemLines = firstIsBullet ? lines : lines.slice(1);
    const items = itemLines
      .filter((l) => l.startsWith("•"))
      .map((l) => l.replace(/^•\s*/, "").trim());
 
    if (items.length === 0) {
      // No bullets found at all -> treat as a plain paragraph rather than
      // inventing an empty heading/list block.
      blocks.push({ intro: lines.join(" "), items: [] });
      continue;
    }
 
    blocks.push({ heading, items });
  }
 
  return blocks.length > 0 ? blocks : [{ intro: text, items: [] }];
}
 
export function MessageText({ text }: { text: string }) {
  const blocks = parseAnswer(text);

  return (
    <div style={{ textAlign: "left", lineHeight: 1.7 }}>
      {blocks.map((b, i) => (
        <div key={i} style={{ marginTop: i === 0 ? 0 : 12 }}>
          {b.intro && <div style={{ whiteSpace: "pre-wrap" }}>{b.intro}</div>}
          {b.heading && (
            <div
              style={{
                fontWeight: 600,
                color: "#1B2A4A",
                fontSize: 14.5,
                marginBottom: 5,
              }}
            >
              {b.heading}
            </div>
          )}
          {b.items.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {b.items.map((it, j) => (
                <li key={j} style={{ marginBottom: 3 }}>
                  {it}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

// =====================================================
// STYLES — token system: ink navy / badge gold / paper grey-blue
// =====================================================
const styles: Record<string, React.CSSProperties> = {
  page: {
    display: "flex",
    height: "100vh",
    width: "100%",
    background: "#EEF0F4",
    fontFamily: "'IBM Plex Sans', sans-serif",
    color: "#1B2A4A",
    textAlign: "left",
  },
  sidebar: {
    width: 260,
    minWidth: 220,
    background: "#1B2A4A",
    color: "#EEF0F4",
    display: "flex",
    flexDirection: "column",
    padding: "22px 18px",
  },
  badge: { background: "#233863", borderRadius: 10, overflow: "hidden", marginBottom: 28 },
  badgeStripe: { height: 5, background: "#C9A227" },
  badgeInner: { display: "flex", alignItems: "center", gap: 10, padding: "14px 14px 16px" },
  badgeMark: {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: 12,
    fontWeight: 500,
    background: "#C9A227",
    color: "#1B2A4A",
    borderRadius: 5,
    padding: "4px 6px",
  },
  wordmark: { fontFamily: "'Fraunces', serif", fontWeight: 600, fontSize: 19, lineHeight: 1.1 },
  tagline: { fontSize: 11.5, color: "#9AA8C4", marginTop: 2 },
  sidebarSection: { flex: 1 },
  sidebarLabel: {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: 10.5,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "#7C8BAE",
    marginBottom: 10,
  },
  chipList: { display: "flex", flexDirection: "column", gap: 8 },
  chip: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    background: "#233863",
    border: "1px solid #33477A",
    color: "#D7DEEC",
    borderRadius: 8,
    padding: "9px 10px",
    fontSize: 13,
    textAlign: "left",
    cursor: "pointer",
    transition: "border-color 0.15s, color 0.15s",
  },
  chipSection: { fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5, color: "#C9A227", minWidth: 22 },
  sidebarFoot: {
    fontSize: 11.5,
    color: "#7C8BAE",
    lineHeight: 1.5,
    borderTop: "1px solid #33477A",
    paddingTop: 14,
  },
  main: { flex: 1, display: "flex", flexDirection: "column", minWidth: 0 },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "18px 28px",
    borderBottom: "1px solid #DDE2EA",
    background: "#FFFFFF",
  },
  headerTitle: { fontFamily: "'Fraunces', serif", fontWeight: 600, fontSize: 20, color: "#1B2A4A" },
  headerSub: { fontSize: 12.5, color: "#6B7590", marginTop: 2 },
  errorPill: {
    fontSize: 11.5,
    background: "#FBEAEA",
    color: "#A23B3B",
    padding: "5px 10px",
    borderRadius: 20,
    fontFamily: "'IBM Plex Mono', monospace",
  },
  chatArea: { flex: 1, overflowY: "auto", padding: "24px 28px", display: "flex", flexDirection: "column", gap: 16 },
  row: { display: "flex", gap: 10, alignItems: "flex-start" },
  messageCol: { display: "flex", flexDirection: "column", maxWidth: "68%", alignItems: "flex-start" },
  avatar: {
    width: 30,
    height: 30,
    minWidth: 30,
    borderRadius: 8,
    background: "#1B2A4A",
    color: "#C9A227",
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: 10.5,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  userBubble: {
    maxWidth: "100%",
    background: "#1B2A4A",
    color: "#F2F4F8",
    padding: "12px 16px",
    borderRadius: "14px 14px 3px 14px",
    fontSize: 14.5,
    textAlign: "left",
  },
  botBubbleWrap: { maxWidth: "100%", position: "relative", display: "flex" },
  botTab: { width: 5, borderRadius: "6px 0 0 6px", background: "#C9A227", flexShrink: 0 },
  botBubble: {
    background: "#FFFFFF",
    border: "1px solid #E3E7EE",
    borderLeft: "none",
    padding: "13px 16px",
    borderRadius: "0 14px 14px 14px",
    fontSize: 14.5,
    color: "#293552",
    boxShadow: "0 1px 2px rgba(27,42,74,0.04)",
    textAlign: "left",
  },
  typingDot: { width: 6, height: 6, borderRadius: "50%", background: "#B9C0D2", display: "inline-block" },

  // --- Citations ---
  citationWrap: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
    paddingLeft: 4,
  },
  citationLabel: {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: 10,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: "#9AA3BC",
    marginRight: 2,
  },
  citationAnchor: { position: "relative" },
  citationBadge: {
    width: 22,
    height: 22,
    borderRadius: "50%",
    border: "1px solid #DADFE8",
    background: "#FFFFFF",
    color: "#5B6786",
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: 11,
    fontWeight: 500,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "background 0.12s, color 0.12s, border-color 0.12s",
    padding: 0,
  },
  popover: {
    position: "absolute",
    top: "calc(100% + 8px)",
    left: 0,
    zIndex: 20,
    width: 280,
    background: "#FFFFFF",
    border: "1px solid #E3E7EE",
    borderRadius: 12,
    boxShadow: "0 8px 24px rgba(27,42,74,0.14), 0 2px 6px rgba(27,42,74,0.08)",
    padding: "12px 14px",
    textAlign: "left",
  },
  popoverHeader: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 },
  popoverFilename: {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: 11.5,
    color: "#1B2A4A",
    fontWeight: 500,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    minWidth: 0,
    textAlign: "left",
  },
  popoverMetaRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  popoverPage: { fontSize: 11, color: "#8891A8" },
  popoverScore: {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: 10.5,
    fontWeight: 500,
    borderRadius: 20,
    padding: "2px 8px",
    border: "1px solid",
    whiteSpace: "nowrap",
  },
  popoverContent: {
    fontSize: 12.5,
    color: "#3C4763",
    lineHeight: 1.6,
    marginTop: 9,
    paddingTop: 9,
    borderTop: "1px dashed #E3E7EE",
    whiteSpace: "pre-wrap",
    textAlign: "left",
    maxHeight: 160,
    overflowY: "auto",
  },
  composer: { display: "flex", gap: 10, padding: "16px 28px 22px", borderTop: "1px solid #DDE2EA", background: "#FFFFFF" },
  input: {
    flex: 1,
    border: "1px solid #DADFE8",
    borderRadius: 10,
    padding: "12px 14px",
    fontSize: 14.5,
    fontFamily: "'IBM Plex Sans', sans-serif",
    background: "#F8F9FB",
    color: "#1B2A4A",
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    background: "#1B2A4A",
    color: "#EEF0F4",
    border: "none",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    transition: "background 0.15s",
  },
};