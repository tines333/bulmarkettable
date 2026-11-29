# bulmarkettable.nl – статичен сайт: build.py прави dist/, nginx го сервира на порт 80
FROM python:3.12-alpine AS build
WORKDIR /src
COPY site/ site/
RUN cd site && python build.py

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 80
