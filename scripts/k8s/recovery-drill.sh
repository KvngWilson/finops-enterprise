#!/usr/bin/env bash
set -euo pipefail
# Run only against the disposable local replica set.
umask 077
archive=${1:?new archive path}
set -C
mongo() { kubectl -n finops-enterprise exec -i mongo-0 -- "$@"; }
mongo mongodump --archive --gzip --db finops > "$archive"
target=drill_$(date +%s)
mongo mongorestore --archive --gzip --nsFrom='finops.*' --nsTo="$target.*" < "$archive"
mongo mongosh --quiet --eval "
const original=db.getSiblingDB('finops'), copy=db.getSiblingDB('$target');
if (!original.accounts.countDocuments({})) quit(2);
for (const c of original.getCollectionNames()) {
  if (original[c].countDocuments({}) !== copy[c].countDocuments({})) quit(1);
}
print('Counts match in $target');"
