FROM python:3.12-slim

# Install uv for fast dependency management
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

WORKDIR /app

# Copy dependency files first (standard optimization)
COPY pyproject.toml uv.lock ./

COPY packages/ ./packages/

# Install project dependencies
RUN uv sync --frozen --no-cache --no-install-project

# Copy the whole project structure
COPY . .

RUN uv sync --frozen --no-cache

# Expose FastAPI port
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://localhost:8000/health', timeout=4).status==200 else 1)"


# Run as a module so internal imports like 'from db.models' work perfectly
CMD ["uv", "run", "python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]