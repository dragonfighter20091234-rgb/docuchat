import io
import uuid

import pytest

from app.service import DocumentService


@pytest.fixture
def service(tmp_path):
    result = DocumentService(tmp_path / "docuchat.sqlite3")
    result.initialize()
    yield result
    result.close()


def seed_document(service, body):
    doc_id = str(uuid.uuid4())
    service.db.execute("INSERT INTO documents VALUES(?,?,?,?,?,?)",
                       (doc_id, "Research notes", "notes.pdf", "hash-" + doc_id, 1, "now"))
    chunk_id = str(uuid.uuid4())
    service.db.execute("INSERT INTO chunks(id,document_id,page,body) VALUES(?,?,?,?)", (chunk_id, doc_id, 3, body))
    service.db.execute("INSERT INTO chunk_search VALUES(?,?,?)", (chunk_id, doc_id, body))
    service.db.commit()
    return doc_id


def test_search_is_scoped_and_answers_cite_pages(service, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    doc_id = seed_document(service, "The greenhouse study found that basil grows faster under blue spectrum light.")
    answer = service.answer(doc_id, "How does basil grow under blue light?")
    assert answer["mode"] == "extractive"
    assert answer["sources"][0]["page"] == 3
    assert "greenhouse" in answer["answer"]


def test_no_match_never_invents_an_answer(service):
    doc_id = seed_document(service, "The greenhouse study measured basil growth.")
    answer = service.answer(doc_id, "What is the annual budget for submarines?")
    assert answer["sources"] == []
    assert "could not find" in answer["answer"]


def test_delete_cascades_history_and_search_rows(service):
    doc_id = seed_document(service, "A passage about effective study design.")
    service.answer(doc_id, "study design")
    assert service.delete_document(doc_id)
    assert service.db.execute("SELECT count(*) FROM chunks WHERE document_id=?", (doc_id,)).fetchone()[0] == 0
    assert service.db.execute("SELECT count(*) FROM chunk_search WHERE document_id=?", (doc_id,)).fetchone()[0] == 0
    assert service.db.execute("SELECT count(*) FROM messages WHERE document_id=?", (doc_id,)).fetchone()[0] == 0
    assert not service.delete_document(doc_id)


def test_chunks_respect_overlap_and_reassemble_content():
    text = "A sentence. " * 200
    chunks = DocumentService._chunks(text)
    assert len(chunks) > 1
    assert max(map(len, chunks)) <= 1000
    assert all(chunks[i][-40:] in chunks[i + 1] for i in range(len(chunks) - 1))


def test_upload_indexes_text_and_rejects_duplicate_pdf(service, monkeypatch):
    class Page:
        def extract_text(self):
            return "A field study records careful notes about seed growth and water."

    class Reader:
        is_encrypted = False
        pages = [Page()]

    monkeypatch.setattr("app.service.PdfReader", lambda *args, **kwargs: Reader())
    document = service.add_pdf("field-study.pdf", b"%PDF-valid-test-fixture")
    assert document["title"] == "field-study"
    assert document["pages"] == 1
    assert service._retrieve(document["id"], "seed growth")
    with pytest.raises(ValueError, match="already in your library"):
        service.add_pdf("duplicate.pdf", b"%PDF-valid-test-fixture")


def test_semantic_retrieval_ranks_vectors(service, monkeypatch):
    doc_id = seed_document(service, "A study about ocean current patterns.")
    chunk_id = str(uuid.uuid4())
    service.db.execute("INSERT INTO chunks(id,document_id,page,body,vector) VALUES(?,?,?,?,?)",
                       (chunk_id, doc_id, 4, "A report on sea circulation.", "[0.9, 0.1]"))
    service.db.commit()
    monkeypatch.setattr(DocumentService, "_embed", staticmethod(lambda _texts: [[1.0, 0.0]]))
    results = service._retrieve(doc_id, "How do the ocean currents move?")
    assert results[0]["page"] == 4


def test_history_for_missing_document_raises(service):
    with pytest.raises(KeyError):
        service.history("missing")
