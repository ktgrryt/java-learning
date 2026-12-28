#!/usr/bin/env sh
set -u

port="${JQ_LAB_PORT:?JQ_LAB_PORT is required}"
mkdir -p runtime/classes

cleanup() {
  if [ -n "${server_pid:-}" ]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if ! javac --release 21 --add-modules jdk.httpserver -d runtime/classes \
    ApiServer.java exercise/ApiClient.java >runtime/compile.log 2>&1; then
  cat runtime/compile.log
  printf 'JQ_CHECK\tFAIL\thttp-success\tHTTPクライアントをコンパイルできません\n'
  printf 'JQ_CHECK\tFAIL\thttp-not-found\tHTTPクライアントをコンパイルできません\n'
  printf 'JQ_CHECK\tFAIL\thttp-timeout\tHTTPクライアントをコンパイルできません\n'
  exit 1
fi

: >runtime/server.log
java --add-modules jdk.httpserver -cp runtime/classes ApiServer "$port" >runtime/server.log 2>&1 &
server_pid=$!

ready=0
i=0
while [ "$i" -lt 50 ]; do
  if grep -Fq "listening on http://localhost:$port" runtime/server.log; then
    ready=1
    break
  fi
  if ! kill -0 "$server_pid" 2>/dev/null; then
    break
  fi
  i=$((i + 1))
  sleep 0.1
done
if [ "$ready" -ne 1 ]; then
  cat runtime/server.log
  printf 'JQ_CHECK\tFAIL\thttp-success\tローカルサーバーの起動を確認できません\n'
  printf 'JQ_CHECK\tFAIL\thttp-not-found\tローカルサーバーの起動を確認できません\n'
  printf 'JQ_CHECK\tFAIL\thttp-timeout\tローカルサーバーの起動を確認できません\n'
  exit 1
fi

java -cp runtime/classes ApiClient "http://localhost:$port" >runtime/client.log 2>&1
client_status=$?
cat runtime/server.log runtime/client.log

fail=0
if [ "$client_status" -eq 0 ] \
    && grep -Fq 'REQ GET /api/items/1' runtime/server.log \
    && grep -Fq '200 {"id":1,"name":"Java"}' runtime/client.log; then
  printf 'JQ_CHECK\tPASS\thttp-success\t実サーバーからHTTP 200とJSONを受信しました\n'
else
  printf 'JQ_CHECK\tFAIL\thttp-success\t実サーバーへ接続し、HTTP 200と期待したJSONを受信できません\n'; fail=1
fi
if [ "$client_status" -eq 0 ] \
    && grep -Fq 'REQ GET /api/items/99' runtime/server.log \
    && grep -Fq '404 {"error":"not found"}' runtime/client.log; then
  printf 'JQ_CHECK\tPASS\thttp-not-found\tHTTP 404のJSONエラーを区別できました\n'
else
  printf 'JQ_CHECK\tFAIL\thttp-not-found\t実サーバーからのHTTP 404の応答を正しく扱えていません\n'; fail=1
fi
if [ "$client_status" -eq 0 ] \
    && grep -Fq 'REQ GET /api/slow' runtime/server.log \
    && grep -Fq 'TIMEOUT /api/slow' runtime/client.log; then
  printf 'JQ_CHECK\tPASS\thttp-timeout\t遅い応答をタイムアウトとして処理しました\n'
else
  printf 'JQ_CHECK\tFAIL\thttp-timeout\t2秒遅延より短い応答タイムアウトを指定し、TIMEOUT /api/slow を出力してください\n'; fail=1
fi
exit "$fail"
