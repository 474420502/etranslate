const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const constantsPath = path.join(root, 'constants.js');
if (!fs.existsSync(constantsPath)) {
    console.error('constants.js not found at', constantsPath);
    process.exit(2);
}

const code = fs.readFileSync(constantsPath, 'utf8');
// Run inside a VM with a fake globalThis
const sandbox = { globalThis: {}, window: {}, console };
vm.createContext(sandbox);
try {
    vm.runInContext(code, sandbox, { filename: 'constants.js' });
} catch (e) {
    console.error('Failed to execute constants.js in VM:', e && e.stack ? e.stack : e);
    process.exit(3);
}

const etr = sandbox.globalThis.etr_constants || sandbox.window.etr_constants;
if (!etr) {
    console.error('etr_constants not created by constants.js');
    process.exit(4);
}

// Basic assertions
const required = ['PROMPT_TEMPLATES', 'DEFAULT_PROMPT_LANGUAGE', 'getDefaultPromptTemplate', 'DEFAULT_OLLAMA_SETTINGS'];
const missing = required.filter((k) => !(k in etr));
if (missing.length) {
    console.error('Missing expected keys in etr_constants:', missing.join(', '));
    process.exit(5);
}

console.log('OK: constants smoke test passed. Found keys:', Object.keys(etr).join(', '));
