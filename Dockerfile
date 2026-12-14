FROM node:24 as build
WORKDIR /app

COPY package*.json /app/

RUN npm ci
COPY . /app
RUN npx ng build --configuration production --deploy-url / --base-href /

FROM nginx
COPY entrypoint-config.sh /docker-entrypoint.d/
RUN chmod +x /docker-entrypoint.d/entrypoint-config.sh
COPY --from=build /app/dist/db-inspector-ui/browser/ /usr/share/nginx/html/
COPY nginx-custom.conf /etc/nginx/conf.d/default.conf