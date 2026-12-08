// Netlify Function -> /.netlify/functions/proxy (diarahkan dari /api/proxy lewat netlify.toml)
const { handle } = require('../../lib/core');

exports.handler = async (event) => {
  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch (e) { body = {}; }
  const out = await handle({ method: event.httpMethod, query: event.queryStringParameters || {}, headers: event.headers || {}, body });
  return { statusCode: out.code, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(out.data) };
};
