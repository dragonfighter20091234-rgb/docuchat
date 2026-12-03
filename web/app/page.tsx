"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { BookOpen, FilePlus2, FileText, MessageSquareText, Send, Trash2 } from "lucide-react";

type Document = { id: string; title: string; filename: string; pages: number; created_at: string };
type Source = { page: number; excerpt: string };
type Message = { role: "user" | "assistant"; body: string; sources?: Source[] };
type BrowserDocument = Document & { passages: Source[]; messages: Message[] };
const browserStoreKey = "docuchat:browser-demo:documents";
const sampleDocument: BrowserDocument = {
  id: "demo-product-discovery",
  title: "A Field Guide to Product Discovery",
  filename: "product-discovery.txt",
  pages: 3,
  created_at: "2026-12-01T00:00:00.000Z",
  passages: [
    { page: 1, excerpt: "Product discovery reduces the risk of building the wrong thing. Teams learn about customer needs, test assumptions, and compare possible solutions before committing to a large implementation." },
    { page: 2, excerpt: "A useful interview asks about recent behavior instead of hypothetical intent. Ask what someone did the last time the problem happened, what they tried, and what made the task difficult." },
    { page: 3, excerpt: "A prototype is an experiment, not a promise. Choose the smallest test that can challenge an important assumption, define what evidence would change the plan, and record what the team learned." },
  ],
  messages: [],
};

export default function Home() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [browserDocuments, setBrowserDocuments] = useState<BrowserDocument[]>([]);
  const [demoMode, setDemoMode] = useState(false);
  const [selected, setSelected] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setDemoMode(!["localhost", "127.0.0.1"].includes(window.location.hostname));
  }, []);

  const refresh = useCallback(async () => {
    if (demoMode) {
      try {
        const saved = localStorage.getItem(browserStoreKey);
        const items = saved ? JSON.parse(saved) as BrowserDocument[] : [sampleDocument];
        if (!saved) localStorage.setItem(browserStoreKey, JSON.stringify(items));
        setBrowserDocuments(items);
        setDocuments(items);
        setSelected((current) => current && items.some((doc) => doc.id === current) ? current : items[0]?.id ?? "");
      } catch { setError("The browser demo library could not be loaded."); }
      return;
    }
    try {
      const response = await fetch("/api/documents");
      if (!response.ok) throw new Error("Could not load your library.");
      const data = await response.json();
      setDocuments(data.documents ?? []);
      setSelected((current) => current && data.documents.some((doc: Document) => doc.id === current)
        ? current : data.documents[0]?.id ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The document service is unavailable.");
    }
  }, [demoMode]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!selected) { setMessages([]); return; }
    if (demoMode) {
      setMessages(browserDocuments.find((doc) => doc.id === selected)?.messages ?? []);
      return;
    }
    let active = true;
    fetch(`/api/documents/${selected}/history`).then((response) => response.ok ? response.json() : { messages: [] })
      .then((data) => { if (active) setMessages((data.messages ?? []).map((message: Message) => message)); });
    return () => { active = false; };
  }, [selected, demoMode, browserDocuments]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("pdf") as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true); setError("");
    if (demoMode) {
      const extension = file.name.split(".").pop()?.toLowerCase();
      if (!["txt", "md"].includes(extension ?? "")) {
        setError("This browser demo accepts .txt and .md files. PDF extraction is available in the local full-stack app.");
        setBusy(false);
        return;
      }
      try {
        const content = await file.text();
        const chunks = content.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
        if (!chunks.length) throw new Error("That file does not contain readable text.");
        const doc: BrowserDocument = {
          id: `demo-${crypto.randomUUID()}`, title: file.name.replace(/\.[^.]+$/, ""), filename: file.name,
          pages: chunks.length, created_at: new Date().toISOString(),
          passages: chunks.map((excerpt, index) => ({ page: index + 1, excerpt: excerpt.slice(0, 1600) })), messages: [],
        };
        const items = [doc, ...browserDocuments];
        localStorage.setItem(browserStoreKey, JSON.stringify(items));
        setBrowserDocuments(items); setDocuments(items); setSelected(doc.id); input.value = "";
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not read this file."); }
      finally { setBusy(false); }
      return;
    }
    const body = new FormData(); body.set("file", file);
    try {
      const response = await fetch("/api/documents", { method: "POST", body });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Upload failed.");
      await refresh(); setSelected(data.id); input.value = "";
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Upload failed.");
    } finally { setBusy(false); }
  }

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || question.trim().length < 3) return;
    const prompt = question.trim(); setQuestion(""); setBusy(true); setError("");
    setMessages((current) => [...current, { role: "user", body: prompt }]);
    try {
      if (demoMode) {
        const doc = browserDocuments.find((item) => item.id === selected);
        if (!doc) throw new Error("Choose a document first.");
        const terms = prompt.toLowerCase().match(/[a-z0-9]+/g) ?? [];
        const ranked = doc.passages.map((passage) => ({ passage, score: terms.filter((term) => term.length > 2 && passage.excerpt.toLowerCase().includes(term)).length }))
          .filter((item) => item.score > 0).sort((left, right) => right.score - left.score).slice(0, 2);
        const answer = ranked.length
          ? `Here are the passages that best match your question in “${doc.title}”: ${ranked.map((item) => item.passage.excerpt).join(" ")}`
          : "I could not find a matching passage in this document. Try asking with a term that appears in its text.";
        const reply: Message = { role: "assistant", body: answer, sources: ranked.map((item) => item.passage) };
        const nextMessages = [...(doc.messages ?? []), { role: "user" as const, body: prompt }, reply];
        const items = browserDocuments.map((item) => item.id === doc.id ? { ...item, messages: nextMessages } : item);
        localStorage.setItem(browserStoreKey, JSON.stringify(items)); setBrowserDocuments(items);
        setMessages(nextMessages);
        return;
      }
      const response = await fetch(`/api/documents/${selected}/chat`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: prompt }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not answer this question.");
      setMessages((current) => [...current, { role: "assistant", body: data.answer, sources: data.sources }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not answer this question.");
    } finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this PDF and its chat history?")) return;
    if (demoMode) {
      const items = browserDocuments.filter((doc) => doc.id !== id);
      localStorage.setItem(browserStoreKey, JSON.stringify(items)); setBrowserDocuments(items); setDocuments(items);
      setMessages([]); setSelected(items[0]?.id ?? ""); return;
    }
    const response = await fetch(`/api/documents/${id}`, { method: "DELETE" });
    if (!response.ok) { setError("Could not remove this PDF."); return; }
    setMessages([]); await refresh();
  }

  const current = documents.find((document) => document.id === selected);

  return <main className="shell">
    <aside className="rail">
      <a className="brand" href="#"><span className="brand-icon"><BookOpen size={20} /></span>
        <span>docuchat<small>YOUR READING ROOM</small></span></a>
      <div className="library-head"><div><span className="eyebrow">LIBRARY</span><h2>Your documents</h2></div>
        <span className="count">{String(documents.length).padStart(2, "0")}</span></div>
      <form className="upload" onSubmit={upload}>
        <label htmlFor="pdf"><FilePlus2 size={18} /> {demoMode ? "Add a text file" : "Add a PDF"}</label>
        <input id="pdf" name="pdf" type="file" accept={demoMode ? ".txt,.md,text/plain,text/markdown" : "application/pdf,.pdf"} required />
        <button disabled={busy}>Add to library</button><small>{demoMode ? "TXT or Markdown · stays in this browser" : "PDF only · up to 15 MB"}</small>
      </form>
      <nav className="document-list" aria-label="Your documents">
        {documents.map((document) => <div key={document.id} className={`document-item ${selected === document.id ? "active" : ""}`}>
          <button className="document-select" onClick={() => setSelected(document.id)}>
            <FileText size={18} /><span><strong>{document.title}</strong><small>{document.pages} pages</small></span>
          </button>
          <button className="remove" aria-label={`Remove ${document.title}`} onClick={() => void remove(document.id)}><Trash2 size={15} /></button>
        </div>)}
        {!documents.length && <p className="library-empty">Your documents will appear here.</p>}
      </nav>
      <div className="privacy"><span className="privacy-dot" /><span><strong>{demoMode ? "Browser demo" : "Stored locally"}</strong><small>{demoMode ? "Text and chats stay in this browser." : "Text and chats stay on this server."}</small></span></div>
    </aside>

    <section className="workspace">
      <header className="topbar"><div><span className="eyebrow">DOCUMENT ASSISTANT</span>
        <h1>{current?.title ?? "Start with a document"}</h1></div>
        <span className="model-badge"><i /> GROUNDED ANSWERS</span></header>
      {error && <div role="alert" className="error">{error}</div>}
      <div className="thread" aria-live="polite">
        {!current ? <div className="empty"><div className="empty-icon"><BookOpen size={27} /></div>
          <h2>A clearer way through your PDFs.</h2><p>Add a document, then ask a question. Answers cite the page excerpts they use.</p></div>
          : messages.length === 0 ? <div className="welcome"><div className="welcome-icon"><MessageSquareText size={22} /></div>
            <span className="eyebrow">READY WHEN YOU ARE</span><h2>What would you like to understand?</h2>
            <p>Ask about a concept, a detail, or how two ideas connect.</p><div className="suggestions">
              <button onClick={() => setQuestion("What is this document about?")}>Summarize the main idea <span>↗</span></button>
              <button onClick={() => setQuestion("What key points should I remember?")}>Find the key points <span>↗</span></button>
            </div></div>
            : <div className="messages">{messages.map((message, index) => <article key={index} className={`message ${message.role}`}>
              <div className="avatar">{message.role === "assistant" ? <BookOpen size={16} /> : "Y"}</div>
              <div className="bubble"><span className="eyebrow">{message.role === "assistant" ? "DOCUCHAT" : "YOU"}</span>
                <p>{message.body}</p>{message.sources?.length ? <div className="sources"><span className="eyebrow">SOURCES</span>
                  {message.sources.map((source, sourceIndex) => <details key={`${source.page}-${sourceIndex}`}>
                    <summary>Page {source.page}</summary><p>{source.excerpt}</p></details>)}</div> : null}</div>
            </article>)}{busy && <div className="typing"><i /><i /><i /> Finding passages</div>}</div>}
      </div>
      <form className="composer" onSubmit={ask}><label htmlFor="question">Ask about this document</label>
        <div className="input-row"><input id="question" value={question} onChange={(event) => setQuestion(event.target.value)}
          placeholder={selected ? "Ask a question grounded in your PDF..." : "Choose or add a PDF first"} disabled={!selected || busy} />
          <button aria-label="Send question" disabled={!selected || busy || question.trim().length < 3}><Send size={18} /></button></div>
        <div className="composer-hint"><span>Answers use the selected document only</span><span>Enter to send</span></div>
      </form>
    </section>
  </main>;
}

