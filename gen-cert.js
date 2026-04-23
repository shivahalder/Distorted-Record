/**
 * Run once:  node gen-cert.js
 * Generates self-signed cert.pem + privkey.pem in the same folder.
 * For a real domain use Let's Encrypt (free) — replace these files with yours.
 */

const { execSync } = require('child_process');
const fs   = require('path');
const path = require('path');

const DIR      = __dirname;
const CERT     = path.join(DIR, 'cert.pem');
const KEY      = path.join(DIR, 'privkey.pem');

// Try OpenSSL first (available on most systems)
function tryOpenSSL() {
    try {
        execSync(
            `openssl req -x509 -newkey rsa:2048 -keyout "${KEY}" -out "${CERT}" -days 365 -nodes` +
            ` -subj "/CN=localhost/O=DistortedRecords/C=US"`,
            { stdio: 'pipe' }
        );
        return true;
    } catch {
        return false;
    }
}

// Pure-Node fallback using the selfsigned package
function trySelfsigned() {
    try {
        const selfsigned = require('selfsigned');
        const attrs = [
            { name: 'commonName',         value: 'localhost' },
            { name: 'organizationName',   value: 'Distorted Records' },
            { name: 'countryName',        value: 'US' },
        ];
        const opts = { days: 365, algorithm: 'sha256', keySize: 2048 };
        const pems = selfsigned.generate(attrs, opts);
        require('fs').writeFileSync(CERT, pems.cert);
        require('fs').writeFileSync(KEY,  pems.private);
        return true;
    } catch (e) {
        console.error('selfsigned error:', e.message);
        return false;
    }
}

console.log('Generating self-signed SSL certificate...\n');

let ok = tryOpenSSL();
if (!ok) {
    console.log('OpenSSL not found, trying selfsigned package...');
    console.log('Installing selfsigned (one-time)...');
    try { execSync('npm install selfsigned --no-save', { stdio: 'inherit' }); } catch {}
    ok = trySelfsigned();
}

if (ok) {
    console.log('\n  cert.pem    — certificate (give this to browsers / Coolify)');
    console.log('  privkey.pem — private key  (keep this secret)\n');
    console.log('  Restart admin.js — HTTPS will be active on port 3443');
    console.log('  Visit: https://localhost:3443\n');
    console.log('  NOTE: Browsers will warn about self-signed certs. Click "Advanced -> Proceed".');
    console.log('  For a real domain, replace cert.pem + privkey.pem with your Let\'s Encrypt files.\n');
} else {
    console.error('Could not generate certs. Install OpenSSL or run: npm install selfsigned');
    process.exit(1);
}
