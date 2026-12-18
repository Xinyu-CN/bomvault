#!/bin/sh
set -eu

: "${DATABASE_URL:=file:/data/bomvault.db}"
export DATABASE_URL

/opt/prisma-cli/node_modules/.bin/prisma db push --skip-generate --schema=./prisma/schema.prisma

exec node server.js
