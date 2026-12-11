FROM node:22-alpine
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY server.js .
USER node
EXPOSE 4000
CMD ["node","server.js"]
