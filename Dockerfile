FROM python:3.13-slim

WORKDIR /app
COPY . /app

ENV PORT=8000
ENV HOST=0.0.0.0
ENV DESKORA_DB_PATH=/data/deskora.db

RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 8000

CMD ["python", "server/app.py"]
