# DocuChat API

Install `requirements.txt`, then run `uvicorn app.main:app --reload --port 8000`. The service stores data in local SQLite. Configure `DOCUCHAT_DB_PATH`, `WEB_ORIGIN`, and optionally the OpenAI environment variables. `GET /health` is a readiness check.
