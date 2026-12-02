"use client";

import { FormEvent, useEffect, useState } from "react";
import { BookOpen, FilePlus2, FileText, MessageSquareText, Send, Trash2 } from "lucide-react";

type Document = { id: string; title: string; filename: string; pages: number; created_at: string };
type Source = { page: number; excerpt: string };
type Message = { role: "user" | "assistant"; body: string; sources?: Source[] };

export default function Home() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [selected, setSelected] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function refresh() {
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
  }

  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (!selected) { setMessages([]); return; }
    let active = true;
    fetch(`/api/documents/${selected}/history`).then((response) => response.ok ? response.json() : { messages: [] })
      .then((data) => { if (active) setMessages((data.messages ?? []).map((message: Message) => message)); });
    return () => { active = false; };
  }, [selected]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("pdf") as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true); setError("");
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
        <label htmlFor="pdf"><FilePlus2 size={18} /> Add a PDF</label>
        <input id="pdf" name="pdf" type="file" accept="application/pdf,.pdf" required />
        <button disabled={busy}>Add to library</button><small>PDF only · up to 15 MB</small>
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
      <div className="privacy"><span className="privacy-dot" /><span><strong>Stored locally</strong><small>Text and chats stay on this server.</small></span></div>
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
