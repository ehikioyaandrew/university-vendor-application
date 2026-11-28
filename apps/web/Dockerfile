# Angular static site → nginx
FROM node:22-bookworm-slim AS build
WORKDIR /app
ARG ANGULAR_CONFIGURATION=production
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build -- --configuration=${ANGULAR_CONFIGURATION}

FROM nginx:1.27-alpine AS runner
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/web/browser /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
