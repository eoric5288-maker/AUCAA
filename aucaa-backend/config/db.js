const mysql = require('mysql2/promise')
const path = require('path')
require('dotenv').config({ path: path.join(__dirname, '../.env') })

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'aucaa_user',
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'aucaa_db',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  supportBigNumbers: true,
  bigNumberStrings: true
})

// Add query method as alias to execute
pool.query = pool.execute

module.exports = pool
