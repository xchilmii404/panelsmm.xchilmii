// Vercel Serverless Function -> /api/proxy
const { handle } = require('../lib/core');

module.exports = async (req, res) => {
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const out = await handle({ method: req.method, query: req.query || {}, headers: req.headers, body: body || {} });
  res.setHeader('Cache-Control', 'no-store');
  res.status(out.code).json(out.data);
};
