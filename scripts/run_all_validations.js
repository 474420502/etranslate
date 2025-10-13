const { spawnSync } = require('child_process');
const path = require('path');

function run(cmd, args) {
    const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: path.resolve(__dirname, '..') });
    if (r.error) throw r.error;
    if (r.status !== 0) process.exit(r.status);
}

console.log('Running scripts/check_prompts.js');
run('node', ['./scripts/check_prompts.js']);
console.log('\nRunning scripts/validate_js_syntax.js');
run('node', ['./scripts/validate_js_syntax.js']);
console.log('\nRunning scripts/validate_constants_smoke.js');
run('node', ['./scripts/validate_constants_smoke.js']);
console.log('\nAll validations passed.');
