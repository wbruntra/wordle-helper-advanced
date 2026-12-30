# Blood backend

A rewrite of the wordle-helper HTTP API in [Blood](https://blood-lang.org) 0.0.27.
This serves the live site, under pm2 as `wordle-helper-api`
(`../ecosystem.config.cjs`). The deploy playbook builds it on the server, which
needs Blood installed.

```sh
blood check && blood test && blood lint
blood build --release server.main -o wordle-server
./wordle-server                                   # http://127.0.0.1:3001
bun parity/compare.ts wordle-server 200           # compare with the TypeScript server
```

## Layout

| Folder       | Contents                                           |
| ------------ | -------------------------------------------------- |
| `wordle/`    | Game rules and the word list                       |
| `solver/`    | Guess strategies and auto-play                     |
| `store/`     | SQLite queries                                     |
| `api/`       | Routes, request and response shapes, error replies |
| `main.blood` | Wiring only                                        |

The word list is read from `shared/src/likely-words.json`, the same file the
client bundles. `shared/src/api.ts` remains the API contract; `api/contract.blood`
must match it.

## Settings

| Variable     | Default                           |
| ------------ | --------------------------------- |
| `PORT`       | `3001`                            |
| `DB_PATH`    | `../wordle.sqlite3`               |
| `WORDS_PATH` | `../shared/src/likely-words.json` |

## Differences from the TypeScript server

- Malformed JSON gets a 400 instead of a 500.
- Error messages are worded differently; status codes match in the cases compared.
- Auto-play steps omit `binSizes` and `variance`, which are not in the contract.
- A second guess computed on the fly is added to the cache as one row, instead of
  rewriting every row for that opening word.
- It listens on 127.0.0.1 only.

## Operating notes

- Blood is pre-alpha with no compatibility promise; `package.blood` pins the compiler.
- A runtime trap (for example an out-of-bounds index) exits the whole process;
  pm2 restarts it.
- nginx terminates TLS; this server speaks plain HTTP on loopback.
- SQLite access uses `bsqlite`, a reimplementation, which puts the database in
  WAL mode. `../update-wordle-answers.ts` writes to the same file through SQLite.

## The TypeScript server

`../bin/www` is no longer run in production. It stays as the fallback and as the
reference for `parity/compare.ts`. To roll back, point `../ecosystem.config.cjs`
at it (`script: 'bin/www'`, `interpreter: 'bun'`) and deploy.
