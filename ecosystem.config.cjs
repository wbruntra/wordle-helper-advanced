const path = require('path')

// The API is the Blood server in server/, built to a native binary by the deploy.
module.exports = {
  apps: [
    {
      name: 'wordle-helper-api',
      script: 'server/wordle-server',
      interpreter: 'none',
      cwd: __dirname,
      watch: false,
      env: {
        PORT: 3001,
        DB_PATH: path.join(__dirname, 'wordle.sqlite3'),
        WORDS_PATH: path.join(__dirname, 'shared/src/likely-words.json'),
      },
    },
  ],
}
