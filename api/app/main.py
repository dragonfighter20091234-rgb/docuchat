from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .service import DocumentService

service = DocumentService(Path(os.getenv("DOCUCHAT_DB_PATH", "./data/docuchat.sqlite3")))


@asynccontextmanager
async def lifespan(app: FastAPI):
    service.initialize()
    yield
    service.close()


app = FastAPI(title="DocuChat API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("WEB_ORIGIN", "http://localhost:3000")],
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)


class Question(BaseModel):
    question: str = Field(min_length=3, max_length=2000)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/documents")
def list_documents():
    return {"documents": service.list_documents()}


@app.post("/documents", status_code=201)
async def upload_document(file: UploadFile = File(...)):
    name = file.filename or "document.pdf"
    if file.content_type != "application/pdf" and not name.lower().endswith(".pdf"):
        raise HTTPException(415, "Upload a PDF file.")
    raw = await file.read(15 * 1024 * 1024 + 1)
    if len(raw) > 15 * 1024 * 1024:
        raise HTTPException(413, "PDFs must be 15 MB or smaller.")
    if not raw.startswith(b"%PDF-"):
        raise HTTPException(422, "The uploaded file is not a valid PDF.")
    try:
        return service.add_pdf(name, raw)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.delete("/documents/{document_id}", status_code=204)
def delete_document(document_id: str):
    if not service.delete_document(document_id):
        raise HTTPException(404, "Document not found.")


@app.post("/documents/{document_id}/chat")
def chat(document_id: str, payload: Question):
    try:
        return service.answer(document_id, payload.question)
    except KeyError as exc:
        raise HTTPException(404, "Document not found.") from exc


@app.get("/documents/{document_id}/history")
def history(document_id: str):
    try:
        return {"messages": service.history(document_id)}
    except KeyError as exc:
        raise HTTPException(404, "Document not found.") from exc
