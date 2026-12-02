# Architecture

## Components

- `web/` is the Next.js App Router interface. Route handlers proxy browser requests to FastAPI.
- `api/` validates uploads, extracts PDF text, retrieves relevant passages, persists data, and produces answers.
- SQLite stores document metadata, page-aware text chunks, FTS5 search rows, optional embedding vectors, and chat messages.

## Upload flow

The API checks the PDF signature, extension or MIME type, 15 MB limit, encryption, page count, duplicate hash, and extracted-text size. `pypdf` extracts each page. Text is split into overlapping chunks with source page numbers. Original PDF bytes are discarded after extraction. When an OpenAI key is configured, the chunks are embedded in batches and vectors are stored in SQLite.

## Question flow

The API scopes retrieval to the selected document. If stored vectors exist, it embeds the question and ranks chunks by cosine similarity. Otherwise it uses a parameterized SQLite FTS5 query. The selected excerpts and question are sent to the configured chat model only when a key is present. The model is asked to cite pages and stay within the supplied context. Without a key, matching passages are returned with an explicit extractive label. Messages and source references are stored locally.

## Trust boundaries

There is no authentication or per-user data isolation. Keep the API private on loopback. If embeddings are configured, document chunks and questions go to the embedding provider. For answer synthesis, retrieved excerpts and questions go to the chat provider. The original PDF bytes are never sent to the provider. Review provider retention terms before processing private documents.

## Scaling path

Before hosted multi-user deployment, add identity, tenant-scoped storage, rate limiting, encryption at rest, file scanning, retention controls, and a managed vector store.
