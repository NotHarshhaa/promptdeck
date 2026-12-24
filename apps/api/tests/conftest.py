import os
import tempfile
from pathlib import Path

# Set before app.main is imported: it opens the database and reads provider keys at import time.
os.environ["PROMPTDECK_DB_PATH"] = str(Path(tempfile.mkdtemp()) / "test.db")
os.environ["OPENAI_API_KEY"] = "test-key"
os.environ["ANTHROPIC_API_KEY"] = "test-key"
os.environ["GEMINI_API_KEY"] = ""
# Set explicitly so a developer's own .env cannot change the results.
os.environ["PROMPTDECK_PASSWORD"] = ""
os.environ["CORS_ORIGINS"] = ""
os.environ["PROMPTDECK_ALLOWED_MODELS"] = ""
for limit in ("DAILY_RUNS", "DAILY_TOKENS", "RUNS_PER_MINUTE", "MAX_OUTPUT_TOKENS", "MAX_INPUT_TOKENS"):
    os.environ[f"PROMPTDECK_{limit}"] = "0"
