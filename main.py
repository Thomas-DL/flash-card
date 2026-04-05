from fastapi import FastAPI, HTTPException, Depends
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
import sqlite3
from pydantic import BaseModel
from typing import Optional, Generator

app = FastAPI()
DB_PATH = "flashcards.db"
LAST_N = 10  # Number of recent answers used to compute score


def get_db() -> Generator:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
    finally:
        conn.close()


def init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS categories (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            name        TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS flashcards (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
            front       TEXT NOT NULL,
            back        TEXT NOT NULL,
            created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS answers (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            flashcard_id INTEGER NOT NULL REFERENCES flashcards(id) ON DELETE CASCADE,
            correct      INTEGER NOT NULL,
            answered_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    conn.close()


init_db()


# ── helpers ──────────────────────────────────────────────────────────────────

def _color(score: int) -> str:
    if score >= 80: return "green"
    if score >= 60: return "yellow"
    if score >= 40: return "orange"
    return "red"


def card_stats(conn, card_id: int) -> dict:
    rows = conn.execute(
        "SELECT correct FROM answers WHERE flashcard_id=? ORDER BY answered_at DESC LIMIT ?",
        (card_id, LAST_N),
    ).fetchall()
    if not rows:
        return {"score": None, "color": "gray", "total_answers": 0}
    total = len(rows)
    correct = sum(r["correct"] for r in rows)
    score = round(correct / total * 100)
    return {"score": score, "color": _color(score), "total_answers": total}


def cat_avg(conn, cat_id: int) -> dict:
    cards = conn.execute(
        "SELECT id FROM flashcards WHERE category_id=?", (cat_id,)
    ).fetchall()
    card_count = len(cards)
    if not cards:
        return {"avg_score": None, "color": "gray", "card_count": 0}
    scores = [card_stats(conn, c["id"])["score"] for c in cards]
    valid = [s for s in scores if s is not None]
    if not valid:
        return {"avg_score": None, "color": "gray", "card_count": card_count}
    avg = round(sum(valid) / len(valid))
    return {"avg_score": avg, "color": _color(avg), "card_count": card_count}


# ── schemas ───────────────────────────────────────────────────────────────────

class CategoryIn(BaseModel):
    name: str
    description: str = ""

class FlashcardIn(BaseModel):
    category_id: int
    front: str
    back: str

class AnswerIn(BaseModel):
    flashcard_id: int
    correct: bool


# ── categories ────────────────────────────────────────────────────────────────

@app.get("/api/categories")
def list_categories(conn=Depends(get_db)):
    cats = conn.execute("SELECT * FROM categories ORDER BY name").fetchall()
    return [{**dict(c), **cat_avg(conn, c["id"])} for c in cats]

@app.post("/api/categories", status_code=201)
def create_category(data: CategoryIn, conn=Depends(get_db)):
    cur = conn.execute(
        "INSERT INTO categories(name,description) VALUES(?,?)",
        (data.name.strip(), data.description.strip()),
    )
    conn.commit()
    return dict(conn.execute("SELECT * FROM categories WHERE id=?", (cur.lastrowid,)).fetchone())

@app.put("/api/categories/{id}")
def update_category(id: int, data: CategoryIn, conn=Depends(get_db)):
    conn.execute(
        "UPDATE categories SET name=?,description=? WHERE id=?",
        (data.name.strip(), data.description.strip(), id),
    )
    conn.commit()
    cat = conn.execute("SELECT * FROM categories WHERE id=?", (id,)).fetchone()
    if not cat:
        raise HTTPException(404)
    return dict(cat)

@app.delete("/api/categories/{id}")
def delete_category(id: int, conn=Depends(get_db)):
    conn.execute("DELETE FROM categories WHERE id=?", (id,))
    conn.commit()
    return {"ok": True}


# ── flashcards ────────────────────────────────────────────────────────────────

@app.get("/api/flashcards")
def list_flashcards(category_id: Optional[int] = None, conn=Depends(get_db)):
    if category_id:
        cards = conn.execute(
            "SELECT * FROM flashcards WHERE category_id=? ORDER BY id", (category_id,)
        ).fetchall()
    else:
        cards = conn.execute("SELECT * FROM flashcards ORDER BY id").fetchall()
    return [{**dict(c), **card_stats(conn, c["id"])} for c in cards]

@app.post("/api/flashcards", status_code=201)
def create_flashcard(data: FlashcardIn, conn=Depends(get_db)):
    cur = conn.execute(
        "INSERT INTO flashcards(category_id,front,back) VALUES(?,?,?)",
        (data.category_id, data.front.strip(), data.back.strip()),
    )
    conn.commit()
    return dict(conn.execute("SELECT * FROM flashcards WHERE id=?", (cur.lastrowid,)).fetchone())

@app.put("/api/flashcards/{id}")
def update_flashcard(id: int, data: FlashcardIn, conn=Depends(get_db)):
    conn.execute(
        "UPDATE flashcards SET category_id=?,front=?,back=? WHERE id=?",
        (data.category_id, data.front.strip(), data.back.strip(), id),
    )
    conn.commit()
    card = conn.execute("SELECT * FROM flashcards WHERE id=?", (id,)).fetchone()
    if not card:
        raise HTTPException(404)
    return dict(card)

@app.delete("/api/flashcards/{id}")
def delete_flashcard(id: int, conn=Depends(get_db)):
    conn.execute("DELETE FROM flashcards WHERE id=?", (id,))
    conn.commit()
    return {"ok": True}


# ── answers & revision ────────────────────────────────────────────────────────

@app.post("/api/answers")
def record_answer(data: AnswerIn, conn=Depends(get_db)):
    conn.execute(
        "INSERT INTO answers(flashcard_id,correct) VALUES(?,?)",
        (data.flashcard_id, 1 if data.correct else 0),
    )
    conn.commit()
    return {"ok": True}

@app.get("/api/categories/{id}/revision")
def revision_cards(id: int, conn=Depends(get_db)):
    cards = conn.execute(
        "SELECT * FROM flashcards WHERE category_id=?", (id,)
    ).fetchall()
    result = []
    for c in cards:
        stats = card_stats(conn, c["id"])
        if stats["color"] in ("red", "orange", "gray"):
            result.append({**dict(c), **stats})
    return result


# ── static files ──────────────────────────────────────────────────────────────

app.mount("/static", StaticFiles(directory="static"), name="static")

@app.get("/")
def index():
    return FileResponse("static/index.html")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
