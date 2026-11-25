FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY scenarios ./scenarios
COPY journeys ./journeys

ENV DB_PATH=/data/continuum.db
ENV SCENARIOS_DIR=/app/scenarios
ENV JOURNEYS_DIR=/app/journeys
VOLUME ["/data"]

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
