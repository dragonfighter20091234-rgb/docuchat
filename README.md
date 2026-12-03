# DocuChat

DocuChat is a document question-answering workspace for text-based PDFs. Upload a document, ask a question, and inspect the page excerpts behind each answer.

> **Project status:** portfolio MVP. Document metadata, extracted text, and chat history stay in a local SQLite database. Original PDF bytes are discarded after extraction. Without model credentials, matching passages are returned as extractive answers. Scanned PDFs require OCR and are rejected when they contain no selectable text.

## Features

- Add and manage multiple PDFs; duplicate uploads are detected.
- Extract text page by page and split it into overlapping retrieval chunks.
- Retrieve with local SQLite FTS5 ranking or optional OpenAI embeddings and cosine similarity.
- Ask questions about one selected document and inspect page-number citations.
- Persist document metadata and conversation history in SQLite.
- Optional OpenAI answer synthesis grounded in retrieved excerpts.
- Limits: 15 MB per upload, 50 pages, and 300,000 extracted characters.
- Responsive interface with upload, empty, loading, error, and no-match states.

## Technology

- Web: Next.js 15, React 19, TypeScript, Lucide.
- API: Python 3.12+, FastAPI, pypdf, SQLite FTS5.
- Tests: pytest, ESLint, TypeScript, Next.js production build.

## Architecture

The Next.js app serves the workspace and proxies same-origin requests to FastAPI. The API validates PDFs, extracts text, stores page-aware chunks in SQLite, and retrieves evidence. Without a key, retrieval uses FTS5. With `OPENAI_API_KEY`, chunk embeddings use `OPENAI_EMBEDDING_MODEL` and answers use `OPENAI_MODEL`. The PDF itself is not sent to the model provider; document chunks and questions are sent for embedding, and retrieved excerpts and questions are sent for answer generation. Review your provider's retention settings before uploading sensitive content. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run locally

Requirements: Python 3.12+ and Node.js 20+.

```powershell
# API terminal
cd api
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Web terminal
cd web
Copy-Item .env.example .env.local
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Set `OPENAI_API_KEY` in the API process to enable embeddings and synthesized answers. Never commit credentials.

## Public browser demo

The hosted frontend includes a synthetic three-page field guide so visitors can ask passage-grounded questions without connecting to the Python service. In hosted mode, `.txt` and `.md` uploads, extracted passages, and chat history stay in that browser's local storage. This preview does not process PDFs or call an AI model; the complete PDF workflow requires the local FastAPI + SQLite setup above. Do not enter sensitive material into a public demo.

To try a sample document, upload [`api/docs/greenhouse-notes.pdf`](api/docs/greenhouse-notes.pdf) and ask how blue-spectrum light affects basil growth.

## Container setup

Copy the root `.env.example` to `.env`, optionally add an OpenAI key, then start both services:

```bash
docker compose up --build
```

The web app is published on `127.0.0.1:3000`, the API on `127.0.0.1:8000`, and the local database is stored under `api/data/`. The compose file binds to loopback; keep this single-user MVP off public networks.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DOCUCHAT_DB_PATH` | `./data/docuchat.sqlite3` | SQLite database location |
| `WEB_ORIGIN` | `http://localhost:3000` | Allowed API origin |
| `DOCUCHAT_API_URL` | `http://127.0.0.1:8000` | FastAPI origin used by Next.js |
| `OPENAI_API_KEY` | unset | Enables embedding retrieval and answer synthesis |
| `OPENAI_MODEL` | `gpt-4o-mini` | Chat completions model |
| `OPENAI_EMBEDDING_MODEL` | `text-embedding-3-small` | Embedding model |

## Testing

```powershell
cd api
$env:PYTHONPATH = "."
pytest tests
cd ..\web
npm ci
npm run lint
npm run typecheck
npm run build
```

## Screenshots

![DocuChat workspace showing a page-cited answer from a sample PDF.](docs/screenshots/docuchat-workspace.png)

## Security and limitations

This release is a local, single-user MVP. It has no authentication, quotas, malware scanning, or per-user isolation. Keep it on loopback; do not expose it to a public network. OCR is not included. Model answers can be wrong, so verify the cited excerpts. Configure provider settings and review retention policies before processing confidential PDFs.

## Future improvements

- Add OCR for scanned PDFs.
- Add user authentication, tenant-scoped storage, retention controls, and rate limiting before hosted deployment.
- Add document labels, conversation export, and a separately managed vector store for larger libraries.

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under MIT; see [LICENSE](LICENSE).
