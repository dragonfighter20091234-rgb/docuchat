# Contributing

Focused issues and pull requests are welcome. Add tests for behavior changes.

1. Fork the repository and work on a feature branch.
2. Install the API dependencies from `api/requirements.txt` and the web dependencies with `npm ci` in `web/`.
3. Run `PYTHONPATH=api pytest api/tests`, then `npm run lint`, `npm run typecheck`, and `npm run build` in `web/`.
4. Explain user-visible changes, configuration changes, and any migration steps.

Never commit API keys, private PDFs, local databases, or `.env` files.
