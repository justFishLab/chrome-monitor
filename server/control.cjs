const fs = require('node:fs');
function minutes(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 15 || n > 360) throw new Error('Durasi harus 15–360 menit.');
  return n;
}
function webUrl(value) {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('URL tidak valid.');
  const url = new URL(value.includes('://') ? value : `https://${value}`);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Gunakan URL HTTP/HTTPS tanpa kredensial.');
  return url.href;
}
function schedule(value) {
  if (!value || !Array.isArray(value.hours) || !value.hours.every(n => Number.isInteger(n) && n >= 0 && n <= 23)) throw new Error('Jam harus 0–23 UTC.');
  return { hours: [...new Set(value.hours)].sort((a,b) => a-b), minutes: minutes(value.minutes) };
}
function deadline(start, duration) {
  // Duration covers installation + browsing + backup, with eight minutes for cleanup.
  return start + (minutes(duration) - 8) * 60000;
}
function atomicJson(path, value) {
  fs.writeFileSync(`${path}.new`, JSON.stringify(value));
  fs.renameSync(`${path}.new`, path);
}
module.exports = { minutes, webUrl, schedule, deadline, atomicJson };
