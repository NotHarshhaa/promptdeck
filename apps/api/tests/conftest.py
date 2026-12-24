import os
import tempfile
from pathlib import Path

# Set before app.main is imported: it opens the database and reads provider keys at import time.
os.environ["PROMPTDECK_DB_PATH"] = str(Path(tempfile.mkdtemp()) / "test.db")
os.environ["OPENAI_API_KEY"] = "test-key"
os.environ["ANTHROPIC_API_KEY"] = "test-key"
os.environ["GEMINI_API_KEY"] = ""
