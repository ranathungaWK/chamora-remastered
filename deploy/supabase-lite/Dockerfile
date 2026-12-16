FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN pip install --no-cache-dir "fastapi==0.115.*" "uvicorn==0.32.*" "httpx==0.28.*" "python-multipart==0.0.*" \
    && useradd -r -u 10001 supa && mkdir /data && chown supa /data
COPY app.py ./
USER supa
EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
