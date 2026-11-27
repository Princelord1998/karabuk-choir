"""Rendering service: JSON in, PDF out. Stateless - it never touches the database."""
import datetime, hashlib, json, os
from flask import Flask, Response, jsonify, request
from docx_markers import check_template, fill_markers
from docx_to_pdf import convert as docx_to_pdf, warm_up

app = Flask(__name__)
HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, "template_markers.docx")
DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _template_info():
    """Describe the marker template used for all generated programs."""
    path = TEMPLATE
    try:
        from docx import Document
        lines = [p.text.strip()[:70] for p in Document(path).paragraphs if p.text.strip()]
        return dict(path=os.path.abspath(path), size_kb=round(os.path.getsize(path) / 1024),
                    modified=datetime.datetime.fromtimestamp(os.path.getmtime(path)).isoformat(timespec="minutes"),
                    first_lines=lines[:6])
    except Exception as e:
        return dict(path=os.path.abspath(path), error=str(e))


print("[renderer] template in use:", _template_info(), flush=True)
LAST = {"ok": None, "engine": None, "error": None}     # result of the most recent preview
try:
    warm_up()                                           # start Word in the background: first preview is faster
except Exception as _e:
    print("[renderer] could not pre-start Word:", _e, flush=True)


def _validated(body):
    datetime.date.fromisoformat(body["date"])
    entries = body["entries"]
    assert isinstance(entries, list)
    for e in entries:
        assert isinstance(e["section"], str) and isinstance(e["title"], str) and isinstance(e["verses"], list)
    return entries


@app.get("/health")
def health():
    return jsonify(ok=True)


def _build_docx(body, entries):
    """Create every program from the marker template, removing sections without songs."""
    _, problems = check_template(TEMPLATE)
    if problems:
        raise ValueError(f"Invalid marker template: {'; '.join(problems)}")
    data, report = fill_markers(TEMPLATE, entries, body["date"], body.get("community") or "", "remove")
    headers = {
        "X-Edit-Report": "; ".join(f"{name}: {status}" for name, status in report if status != "filled")
        .encode("ascii", "ignore").decode()
    }
    return data, headers


def _entries_or_400(body):
    try:
        return _validated(body), None
    except (KeyError, ValueError, AssertionError, TypeError):
        return None, (jsonify(error="expected {date: 'YYYY-MM-DD', community?: str, entries: [{section, title, verses}]}"), 400)


@app.post("/render")
def render():
    """Render a PDF preview from the marker template only."""
    body = request.get_json(silent=True) or {}
    entries, err = _entries_or_400(body)
    if err:
        return err
    try:
        stamp = os.path.getmtime(TEMPLATE)
        key = hashlib.sha1((json.dumps(body, sort_keys=True) + str(stamp)).encode()).hexdigest()
        data, _ = _build_docx(body, entries)
        pdf, engine = docx_to_pdf(data, key)
        LAST.update(ok=True, engine=engine, error=None)
        return Response(pdf, mimetype="application/pdf", headers={"X-Engine": engine})
    except (RuntimeError, ValueError, OSError) as e:
        reason = str(e)
        LAST.update(ok=False, engine=None, error=reason)
        print(f"[preview] could not render from marker template: {reason}", flush=True)
        return jsonify(error=f"Preview from marker template failed: {reason}"), 503


@app.post("/render-docx")
def render_docx():
    """Fill the marker template and return the .docx."""
    body = request.get_json(silent=True) or {}
    entries, err = _entries_or_400(body)
    if err:
        return err
    try:
        data, headers = _build_docx(body, entries)
    except (ValueError, OSError) as e:      # missing marker / file not found
        return jsonify(error=str(e)), 500
    return Response(data, mimetype=DOCX_MIME, headers=headers)


@app.get("/preview-status")
def preview_status():
    """What the most recent preview used. No conversion here, so it is instant.
    ok: null = no preview made yet, true = made from your Word template, false = failed (see error)."""
    return jsonify(ok=LAST["ok"], engine=LAST["engine"], error=LAST["error"],
                   hint="Check Word is installed and 'pip install pywin32', or install LibreOffice, then restart app.py",
                   template=_template_info())


@app.get("/check-template")
def check():
    """Validate the Word template: lists its markers and any problem (missing END, bad name...)."""
    try:
        names, problems = check_template(TEMPLATE)
    except OSError as e:
        return jsonify(error=str(e)), 500
    return jsonify(template=_template_info(), markers=names, problems=problems)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5001))
    app.run(host="0.0.0.0", port=port)
