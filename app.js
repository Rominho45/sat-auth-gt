const STORAGE_KEY = 'sat_auth_gt_accounts_v1';
let accounts = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
let videoStream = null;
let scanLoopId = null;

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

function base32ToBytes(base32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
let bits = '';
for (const char of clean) {
const val = alphabet.indexOf(char);
if (val >= 0) bits += val.toString(2).padStart(5, '0');
}
const bytes = new Uint8Array(Math.floor(bits.length / 8));
for (let i = 0; i < bytes.length; i++) {
bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
}
return bytes;
}
async function generateTOTP(secret) {
try {
const keyBytes = base32ToBytes(secret);
if (!keyBytes.length) return 'ERROR';
const counter = Math.floor(Date.now() / 1000 / 30);
const counterBytes = new Uint8Array(8);
let tmp = counter;
for (let i = 7; i >= 0; i--) {
counterBytes[i] = tmp & 0xff;
tmp = Math.floor(tmp / 256);
}
const cryptoKey = await crypto.subtle.importKey(
'raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']
);
const hmac = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counterBytes));
const offset = hmac[hmac.length - 1] & 0x0f;
const binary =
((hmac[offset] & 0x7f) << 24) |
((hmac[offset + 1] & 0xff) << 16) |
((hmac[offset + 2] & 0xff) << 8) |
(hmac[offset + 3] & 0xff);
return String(binary % 1000000).padStart(6, '0');
} catch {
return 'ERROR';
}
}
function showToast(msg) {
const toast = document.getElementById('toast');
toast.textContent = msg;
toast.classList.add('show');
setTimeout(() => toast.classList.remove('show'), 1800);
}
function saveAccounts() {
localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
renderAccounts();
}
async function renderAccounts() {
const listEl = document.getElementById('accountsList');
const query = document.getElementById('searchInput').value.trim().toLowerCase();
const filtered = accounts.filter(
(a) => a.name.toLowerCase().includes(query) || (a.nit && a.nit.toLowerCase().includes(query))
);
if (!filtered.length) {
listEl.innerHTML = <div class="empty"> ${accounts.length ? 'No hay coincidencias con tu búsqueda.' : 'Aún no tienes contribuyentes guardados en este teléfono.<br><br>Toca <b>+ Agregar Cliente</b> y escanea el QR de la Agencia Virtual SAT.'} </div>;
return;
}
const secondsLeft = 30 - (Math.floor(Date.now() / 1000) % 30);
const expiring = secondsLeft <= 5;
const cards = await Promise.all(
filtered.map(async (acc) => {
const code = await generateTOTP(acc.secret);
const formatted = code.length === 6 ? ${code.slice(0, 3)} ${code.slice(3)} : code;
return <div class="card"> <div class="client-info"> <div class="client-name">${escapeHtml(acc.name)}</div> <div class="client-nit">${acc.nit ? 'NIT: ' + escapeHtml(acc.nit) : 'Sin NIT registrado'}</div> </div> <div class="code-area"> <div class="totp-code ${expiring ? 'expiring' : ''}" onclick="copyCode('${code}')">${formatted}</div> <button class="btn-icon" title="Eliminar" onclick="deleteAccount('${acc.id}')">✕</button> </div> </div>;
})
);
listEl.innerHTML = cards.join('');
}
function escapeHtml(str) {
return str.replace(/[&<>"']/g, (m) => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": ''' }[m]));
}
window.copyCode = (code) => {
if (code === 'ERROR') return;
navigator.clipboard.writeText(code);
showToast(Copiado: ${code});
};
window.deleteAccount = (id) => {
if (confirm('¿Eliminar este contribuyente de este teléfono?')) {
accounts = accounts.filter((a) => a.id !== id);
saveAccounts();
}
};
setInterval(() => {
const now = Date.now() / 1000;
const remaining = 30 - (now % 30);
document.getElementById('progressBar').style.width = ${(remaining / 30) * 100}%;
renderAccounts();
}, 1000);
document.getElementById('searchInput').addEventListener('input', renderAccounts);
const addModal = document.getElementById('addModal');
const video = document.getElementById('qrVideo');
const canvas = document.getElementById('qrCanvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
function stopCamera() {
if (scanLoopId) cancelAnimationFrame(scanLoopId);
if (videoStream) videoStream.getTracks().forEach((t) => t.stop());
videoStream = null;
video.style.display = 'none';
}
document.getElementById('openAddBtn').onclick = () => {
document.getElementById('clientName').value = '';
document.getElementById('clientNit').value = '';
document.getElementById('clientSecret').value = '';
addModal.classList.add('active');
};
document.getElementById('closeAddBtn').onclick = () => {
stopCamera();
addModal.classList.remove('active');
};
document.getElementById('startScanBtn').onclick = async () => {
try {
videoStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
video.srcObject = videoStream;
video.style.display = 'block';
await video.play();
const tick = () => {
if (video.readyState === video.HAVE_ENOUGH_DATA) {
canvas.width = video.videoWidth;
canvas.height = video.videoHeight;
ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
const qr = jsQR(imageData.data, imageData.width, imageData.height);
if (qr && qr.data) {
parseOtpUri(qr.data);
stopCamera();
showToast('QR escaneado');
return;
}
}
scanLoopId = requestAnimationFrame(tick);
};
scanLoopId = requestAnimationFrame(tick);
} catch {
alert('No se pudo acceder a la cámara. Verifica permisos en Safari o ingresa la clave manualmente.');
}
};
function parseOtpUri(data) {
try {
if (data.startsWith('otpauth://')) {
const url = new URL(data);
const secret = url.searchParams.get('secret');
const label = decodeURIComponent(url.pathname.replace(/^//totp//, ''));
if (secret) document.getElementById('clientSecret').value = secret;
if (label && !document.getElementById('clientName').value) {
document.getElementById('clientName').value = label.replace(/^SAT:/i, '').trim();
}
} else {
document.getElementById('clientSecret').value = data.trim();
}
} catch {
document.getElementById('clientSecret').value = data.trim();
}
}
document.getElementById('saveClientBtn').onclick = () => {
const name = document.getElementById('clientName').value.trim();
const nit = document.getElementById('clientNit').value.trim();
const secret = document.getElementById('clientSecret').value.trim().replace(/\s+/g, '');
if (!name || !secret) {
alert('Ingresa al menos el nombre del contribuyente y la clave secreta.');
return;
}
accounts.push({ id: crypto.randomUUID(), name, nit, secret });
saveAccounts();
stopCamera();
addModal.classList.remove('active');
showToast('Cliente guardado');
};
const backupModal = document.getElementById('backupModal');
document.getElementById('openBackupBtn').onclick = () => backupModal.classList.add('active');
document.getElementById('closeBackupBtn').onclick = () => backupModal.classList.remove('active');
document.getElementById('exportBtn').onclick = () => {
const blob = new Blob([JSON.stringify(accounts, null, 2)], { type: 'application/json' });
const a = document.createElement('a');
a.href = URL.createObjectURL(blob);
a.download = SAT-Auth-GT-Respaldo-${new Date().toISOString().slice(0, 10)}.json;
a.click();
};
document.getElementById('importInput').onchange = (e) => {
const file = e.target.files[0];
if (!file) return;
const reader = new FileReader();
reader.onload = () => {
try {
const imported = JSON.parse(reader.result);
if (Array.isArray(imported)) {
accounts = [...accounts, ...imported.filter((x) => x.name && x.secret)];
saveAccounts();
backupModal.classList.remove('active');
showToast('Lista importada');
}
} catch {
alert('El archivo no es válido.');
}
};
reader.readAsText(file);
};
renderAccounts();
