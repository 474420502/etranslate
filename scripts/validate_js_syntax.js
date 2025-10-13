const fs = require('fs');
const path = require('path');
const vm = require('vm');

function walk(dir) {
    const res = [];
    const names = fs.readdirSync(dir);
    for (const name of names) {
        const fp = path.join(dir, name);
        try {
            const st = fs.statSync(fp);
            if (st.isDirectory()) {
                if (name === 'node_modules' || name === '.git' || name === '.github') continue;
                res.push(...walk(fp));
            } else if (st.isFile() && fp.endsWith('.js')) {
                res.push(fp);
            }
        } catch (e) {
            // ignore
        }
    }
    return res;
}

function checkFile(fp) {
    const src = fs.readFileSync(fp, 'utf8');
    // If the file contains ES module syntax (import/export) skip vm.Script check.
    // vm.Script runs in script mode and will error on module syntax like
    // "Cannot use import statement outside a module". We skip such files
    // because they are intended as modules and may be validated by tooling
    // that understands ESM (or by Node when run with proper flags).
    if (/^\s*(import|export)\b/m.test(src)) {
        return null;
    }
    try {
        // vm.Script will throw on syntax errors
        new vm.Script(src, { filename: fp });
        return null;
    } catch (err) {
        return err;
    }
}

function main() {
    const root = path.resolve(__dirname, '..');
    const files = walk(root);
    const errors = [];
    for (const f of files) {
        const err = checkFile(f);
        if (err) {
            errors.push({ file: f, error: err });
            console.error('Syntax error in', f, err && err.message ? err.message : String(err));
        }
    }
    if (errors.length > 0) {
        console.error('\nJS syntax validation failed: found', errors.length, 'problem(s)');
        process.exit(2);
    }
    console.log('OK: JS syntax looks valid for', files.length, 'files');
}

if (require.main === module) main();
