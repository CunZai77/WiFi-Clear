'use strict';
// build.py's variant options: without them the build is unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
const python = ['python3', 'python'].find(p => !spawnSync(p, ['--version']).error);

function build(argv) {
  const code = `import json, sys, build
parser, args = build.parse_args(json.loads(sys.argv[1]))
print(json.dumps({"link": build.variant_link_args(args), "labels": build.label_overlay(args.label_suffix), "output": args.output_name}, ensure_ascii=False))`;
  const r = spawnSync(python, ['-B', '-c', code, JSON.stringify(argv)], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('default build adds no link options, no label overlay and keeps the output name', { skip: !python && 'no Python' }, () => {
  assert.deepEqual(build([]), { link: [], labels: {}, output: 'WiFi-Clear-unsigned.apk' });
});

test('test variant renames the package, replaces the version name and labels every language', { skip: !python && 'no Python' }, () => {
  const r = build(['--application-id', 'cn.wificlear.app.test', '--version-name', '1.1.5-test.abc1234',
    '--label-suffix', ' Test', '--label-suffix', 'zh= 测试', '--label-suffix', 'b+zh+Hant= 測試',
    '--output-name', 'WiFi-Clear-test-unsigned.apk']);
  assert.deepEqual(r.link, ['--rename-manifest-package', 'cn.wificlear.app.test', '--version-name', '1.1.5-test.abc1234', '--replace-version']);
  assert.equal(r.output, 'WiFi-Clear-test-unsigned.apk');
  assert.deepEqual(r.labels, {
    values: 'WiFi Clear Test', 'values-b+zh+Hant': 'WiFi 明白 測試', 'values-de': 'WiFi Clear Test',
    'values-ja': 'WiFi Clear Test', 'values-ko': 'WiFi Clear Test', 'values-ru': 'WiFi Clear Test',
    'values-tr': 'WiFi Clear Test', 'values-zh': 'WiFi 明白 测试',
  });
});

test('the APK is aligned for 16 KB pages and the build checks it', () => {
  const src = require('node:fs').readFileSync(path.join(root, 'build.py'), 'utf8');
  assert.match(src, /"zipalign" \+ suffix\), "-f", "-P", "16", "4", base, result\)/);
  assert.match(src, /"zipalign" \+ suffix\), "-c", "-P", "16", "-v", "4", result\)/);
  assert.doesNotMatch(src, /"-p", "4"/, 'no 4 KB page alignment left');
});
