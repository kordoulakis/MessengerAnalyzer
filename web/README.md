# Nostos web app

## Test fixtures

`test/fixtures/` holds small exports in each supported format. `test/fixtures/sample`
is a synthetic Messenger export, regenerated from the repository root with:

    .venv/bin/python benchmarks/generate_sample.py web/test/fixtures/sample --messages 3000 --participants 3 --seed 0

`test/fixtures/sample10` has 10 participants, so it exercises folding into "Other" (more than 8
senders):

    .venv/bin/python benchmarks/generate_sample.py web/test/fixtures/sample10 --messages 3000 --participants 10 --seed 1

`test/expected/*.json` holds the Python package's numbers for each fixture (dashboard
and search KPIs and chart tables, in Europe/Athens). The TypeScript port must match
them. Regenerate from the repository root (on Windows use `.venv\Scripts\python.exe`):

    .venv/bin/python web/scripts/expected.py
