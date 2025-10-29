FROM node:25-alpine3.21

WORKDIR /app

COPY package.json yarn.lock ./
RUN yarn --production --frozen-lockfile

COPY . .

RUN yarn build

EXPOSE 8080

CMD ["yarn", "start"]