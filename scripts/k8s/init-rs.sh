#!/usr/bin/env bash
set -eu
for attempt in {1..60}; do
  if kubectl -n finops-enterprise exec mongo-0 -- mongosh --quiet --eval '
    if (!db.hello().setName) rs.initiate({_id:"rs0",members:[{_id:0,host:"mongo-0.mongo:27017"}]})
    quit(db.hello().isWritablePrimary && db.hello().setName==="rs0" ? 0 : 1)
  '; then exit 0; fi
  sleep 4
done
exit 1
