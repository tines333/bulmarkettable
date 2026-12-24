# bulmarkettable.nl – сайтът + „Настройки“ (/admin) на малък Python сървър (само стандартната библиотека).
# Данните от админа са в /data – том в EasyPanel (Mounts), за да не се губят при deploy.
# Паролите: EasyPanel → Environment → ADMIN_PASSWORD (и по желание EDITOR_PASSWORD).
# Превод BG → EN/NL: с ANTHROPIC_API_KEY – Claude (официалният SDK anthropic), без него – MyMemory.
FROM python:3.12-alpine
WORKDIR /app
RUN pip install --no-cache-dir anthropic maxminddb
COPY site/ /app/
ENV PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 DATA_DIR=/data PORT=80
EXPOSE 80
CMD ["python", "server.py"]
