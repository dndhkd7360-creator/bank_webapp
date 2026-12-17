FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node package.json index.html market.mjs server.mjs ./
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
