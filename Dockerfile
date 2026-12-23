FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json server.mjs ./
COPY public ./public
RUN mkdir -p /data && chown node:node /data
USER node
ENV PORT=3000 DB_PATH=/data/comanda.sqlite
EXPOSE 3000
VOLUME /data
CMD ["node","server.mjs"]
