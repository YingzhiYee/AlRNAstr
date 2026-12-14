FROM node:22-alpine AS frontend
WORKDIR /site
COPY package.json package-lock.json tsconfig.json vite.config.ts index.html ./
COPY frontend ./frontend
COPY public ./public
COPY scripts ./scripts
RUN npm ci && npm run build

FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN python data_release/builder/build_db.py
COPY --from=frontend /site/dist ./dist

ENV PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
CMD ["sh", "-c", "uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
