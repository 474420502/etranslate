const fs = require('fs');
const path = require('path');

// Search for key prompt phrases
const patterns = [
    '你是一位专业翻译。将以下文本翻译为',
    'Translate to **{{targetLangName}}**. Preserve original formatting.',
    'あなたはプロの翻訳者です。以下のテキストを'
];

function walk(dir, filelist = []) {
    const files = fs.readdirSync(dir);
    files.forEach((file) => {
        const fp = path.join(dir, file);
        const stat = fs.statSync(fp);
        if (stat.isDirectory()) {
            if (file === 'node_modules' || file === '.git' || file === 'scripts') return;
            walk(fp, filelist);
        } else {
            filelist.push(fp);
        }
    });
    return filelist;
}

function main() {
    const root = path.resolve(__dirname, '..');
    const allFiles = walk(root);
    const matches = {};

    allFiles.forEach((f) => {
        if (!/\.js$|\.json$|\.html$|\.ts$/.test(f)) return;
        let txt;
        try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { return; }
        patterns.forEach((p) => {
            if (txt.indexOf(p) !== -1) {
                matches[f] = matches[f] || [];
                matches[f].push(p);
            }
        });
    });

    const files = Object.keys(matches);
    if (files.length === 0) {
        console.log('No prompt templates found in workspace.');
        process.exit(0);
    }

    console.log('Found prompt patterns in the following files:');
    files.forEach((f) => {
        console.log('-', path.relative(root, f));
        matches[f].forEach((p) => console.log('   »', p));
    });

    const onlyConstants = files.length === 1 && path.basename(files[0]) === 'constants.js';
    if (onlyConstants) {
        console.log('\nOK: only constants.js contains prompt templates.');
        process.exit(0);
    } else {
        console.warn('\nWARNING: prompt templates appear in multiple files.');
        process.exit(2);
    }
}

main();
