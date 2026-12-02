import hashlib
import json
import math
import os
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

from pypdf import PdfReader

MAX_PAGES = 50
MAX_TEXT_CHARS = 300_000
CHUNK_SIZE = 1_000
CHUNK_OVERLAP = 120


class DocumentService:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db = None

    def initialize(self):
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(self.db_path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS documents(
          id TEXT PRIMARY KEY, title TEXT NOT NULL, filename TEXT NOT NULL,
          sha256 TEXT NOT NULL UNIQUE, pages INTEGER NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS chunks(
          id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          page INTEGER NOT NULL, body TEXT NOT NULL, vector TEXT);
        CREATE VIRTUAL TABLE IF NOT EXISTS chunk_search USING fts5(
          chunk_id UNINDEXED, document_id UNINDEXED, body, tokenize='porter unicode61');
        CREATE TABLE IF NOT EXISTS messages(
          id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          role TEXT NOT NULL, body TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL);
        """)
        columns = {row["name"] for row in self.db.execute("PRAGMA table_info(chunks)")}
        if "vector" not in columns:
            self.db.execute("ALTER TABLE chunks ADD COLUMN vector TEXT")
        self.db.commit()

    def close(self):
        if self.db is not None:
            self.db.close()
            self.db = None

    def list_documents(self):
        return [dict(r) for r in self.db.execute(
            "SELECT id,title,filename,pages,created_at FROM documents ORDER BY created_at DESC")]

    def add_pdf(self, filename: str, raw: bytes):
        digest = hashlib.sha256(raw).hexdigest()
        if self.db.execute("SELECT 1 FROM documents WHERE sha256=?", (digest,)).fetchone():
            raise ValueError("This PDF is already in your library.")
        try:
            from io import BytesIO
            reader = PdfReader(BytesIO(raw), strict=True)
            if reader.is_encrypted:
                raise ValueError("Password-protected PDFs are not supported.")
            if not 1 <= len(reader.pages) <= MAX_PAGES:
                raise ValueError(f"PDFs must contain between 1 and {MAX_PAGES} pages.")
            pages = [(page.extract_text() or "").strip() for page in reader.pages]
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError("Could not read this PDF. Check that it is not damaged.") from exc
        total = sum(map(len, pages))
        if not total:
            raise ValueError("No selectable text was found. Scanned PDFs need OCR before upload.")
        if total > MAX_TEXT_CHARS:
            raise ValueError(f"Extracted text exceeds the {MAX_TEXT_CHARS:,} character limit.")
        doc_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        title = Path(filename).stem[:160] or "Untitled document"
        self.db.execute("INSERT INTO documents VALUES(?,?,?,?,?,?)",
                        (doc_id, title, Path(filename).name[:200], digest, len(pages), now))
        all_chunks = [(page_no, body) for page_no, text in enumerate(pages, 1)
                      for body in self._chunks(text)]
        vectors = self._embed([body for _, body in all_chunks])
        for index, (page_no, body) in enumerate(all_chunks):
                chunk_id = str(uuid.uuid4())
                vector = json.dumps(vectors[index]) if vectors else None
                self.db.execute("INSERT INTO chunks(id,document_id,page,body,vector) VALUES(?,?,?,?,?)",
                                (chunk_id, doc_id, page_no, body, vector))
                self.db.execute("INSERT INTO chunk_search VALUES(?,?,?)", (chunk_id, doc_id, body))
        self.db.commit()
        return {"id": doc_id, "title": title, "filename": Path(filename).name,
                "pages": len(pages), "created_at": now}

    @staticmethod
    def _chunks(text: str):
        text = re.sub(r"\s+", " ", text).strip()
        chunks, start = [], 0
        while start < len(text):
            end = min(start + CHUNK_SIZE, len(text))
            if end < len(text):
                boundary = text.rfind(". ", start + CHUNK_SIZE // 2, end)
                if boundary > start:
                    end = boundary + 1
            part = text[start:end].strip()
            if part:
                chunks.append(part)
            if end >= len(text):
                break
            start = max(start + 1, end - CHUNK_OVERLAP)
        return chunks

    def delete_document(self, doc_id: str):
        self.db.execute("DELETE FROM chunk_search WHERE document_id=?", (doc_id,))
        cur = self.db.execute("DELETE FROM documents WHERE id=?", (doc_id,))
        self.db.commit()
        return cur.rowcount > 0

    def _retrieve(self, doc_id: str, question: str, limit: int = 4):
        query_vector = self._embed([question])
        if query_vector:
            rows = self.db.execute("SELECT id,page,body,vector FROM chunks WHERE document_id=? AND vector IS NOT NULL",
                                   (doc_id,)).fetchall()
            if rows:
                ranked = sorted(rows, key=lambda row: self._cosine(query_vector[0], json.loads(row["vector"])), reverse=True)
                relevant = [row for row in ranked if self._cosine(query_vector[0], json.loads(row["vector"])) >= 0.18]
                return [{"id": row["id"], "page": row["page"], "body": row["body"]}
                        for row in relevant[:limit]]
        stop_words = {"a", "an", "and", "are", "as", "at", "be", "by", "does", "for", "from",
                      "how", "i", "in", "is", "it", "of", "on", "or", "that", "the", "this", "to", "was", "what", "when", "where", "which", "who", "why", "with"}
        terms = [term for term in re.findall(r"[\w-]{2,}", question.lower()) if term not in stop_words]
        if not terms:
            return []
        query = " OR ".join('"' + term.replace('"', '""') + '"' for term in terms[:12])
        try:
            rows = self.db.execute("""SELECT c.id,c.page,c.body,bm25(chunk_search) score
              FROM chunk_search JOIN chunks c ON c.id=chunk_search.chunk_id
              WHERE chunk_search MATCH ? AND c.document_id=? ORDER BY score LIMIT ?""",
              (query, doc_id, limit)).fetchall()
        except sqlite3.OperationalError:
            return []
        return [dict(row) for row in rows]

    @staticmethod
    def _cosine(left, right):
        numerator = sum(a * b for a, b in zip(left, right))
        denominator = math.sqrt(sum(a * a for a in left) * sum(b * b for b in right))
        return numerator / denominator if denominator else 0.0

    @staticmethod
    def _embed(texts):
        if not texts or not os.getenv("OPENAI_API_KEY"):
            return None
        import httpx
        vectors = []
        try:
            for start in range(0, len(texts), 64):
                response = httpx.post("https://api.openai.com/v1/embeddings",
                    headers={"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"},
                    json={"model": os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small"),
                          "input": texts[start:start + 64]}, timeout=45)
                response.raise_for_status()
                vectors.extend(item["embedding"] for item in response.json()["data"])
            return vectors
        except Exception:
            return None

    def answer(self, doc_id: str, question: str):
        doc = self.db.execute("SELECT title FROM documents WHERE id=?", (doc_id,)).fetchone()
        if not doc:
            raise KeyError(doc_id)
        results = self._retrieve(doc_id, question)
        sources = [{"page": r["page"], "excerpt": r["body"][:360]} for r in results]
        if not results:
            response = "I could not find a passage that matches this question in the selected document. Try different wording or check that the PDF contains selectable text."
        elif os.getenv("OPENAI_API_KEY"):
            response = self._llm_answer(doc["title"], question, results)
        else:
            response = "I found these relevant passages. Add OPENAI_API_KEY to enable a synthesized answer.\n\n"
            response += "\n\n".join(f"[Page {r['page']}] {r['body'][:500]}" for r in results[:3])
        now = datetime.now(timezone.utc).isoformat()
        self.db.execute("INSERT INTO messages VALUES(?,?,?,?,?,?)",
                        (str(uuid.uuid4()), doc_id, "user", question, "[]", now))
        self.db.execute("INSERT INTO messages VALUES(?,?,?,?,?,?)",
                        (str(uuid.uuid4()), doc_id, "assistant", response, json.dumps(sources), now))
        self.db.commit()
        return {"answer": response, "sources": sources,
                "mode": "llm" if os.getenv("OPENAI_API_KEY") and results else "extractive"}

    def _llm_answer(self, title, question, results):
        import httpx
        context = "\n\n".join(f"[Page {r['page']}] {r['body']}" for r in results)
        try:
            response = httpx.post("https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"},
                json={"model": os.getenv("OPENAI_MODEL", "gpt-4o-mini"), "temperature": 0.1,
                  "messages": [
                    {"role": "system", "content": "Answer only from the supplied excerpts. Cite factual claims with [Page N]. If the excerpts do not answer, say so."},
                    {"role": "user", "content": f"Document: {title}\nQuestion: {question}\nExcerpts:\n{context}"}]}, timeout=30)
            response.raise_for_status()
            return response.json()["choices"][0]["message"]["content"].strip()
        except Exception:
            return "The AI answer service is unavailable. Relevant source passages are listed below.\n\n" + "\n\n".join(f"[Page {r['page']}] {r['body'][:500]}" for r in results[:3])

    def history(self, doc_id: str):
        if not self.db.execute("SELECT 1 FROM documents WHERE id=?", (doc_id,)).fetchone():
            raise KeyError(doc_id)
        return [{**dict(row), "sources": json.loads(row["sources"])} for row in self.db.execute(
            "SELECT role,body,sources,created_at FROM messages WHERE document_id=? ORDER BY rowid", (doc_id,))]
