#!/bin/sh
set -eu

test -f /app/node_modules/.prisma/client/default.js
exec npm run cf:migrate -- "$@"
