FROM python:3.12-slim

WORKDIR /app

COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY . .

ENV FLASK_DEBUG=0

EXPOSE 5000
CMD ["sh", "-c", "exec python -m gunicorn --bind 0.0.0.0:${PORT:-5000} --workers 2 'backend.app:create_app()'"]