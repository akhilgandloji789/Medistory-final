FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY backend/supabase ./supabase
COPY backend/scripts ./scripts
COPY voice_pipeline/backend ./voice_pipeline/backend
COPY model/scripts ./model/scripts

EXPOSE 8080

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080} --timeout-keep-alive 75 --proxy-headers --forwarded-allow-ips '*'"]
