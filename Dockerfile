FROM node:20-bookworm AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .

FROM node:20-bookworm-slim
ENV NODE_ENV=production
ENV TZ=Asia/Jakarta
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /data/uploads
EXPOSE 8080
CMD ["node", "src/server.js"]
