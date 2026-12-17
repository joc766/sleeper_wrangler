import sqlite3
from contextlib import contextmanager
from uuid import uuid4


@contextmanager
def transaction(conn: sqlite3.Connection):
    """Commit standalone writes, or nest safely inside a larger import."""
    name = f"import_{uuid4().hex}"
    conn.execute(f"SAVEPOINT {name}")
    try:
        yield
    except BaseException:
        conn.execute(f"ROLLBACK TO {name}")
        conn.execute(f"RELEASE {name}")
        raise
    else:
        conn.execute(f"RELEASE {name}")
