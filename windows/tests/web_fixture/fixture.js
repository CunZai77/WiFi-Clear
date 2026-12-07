'use strict';

const host = window.chrome?.webview;
const results = document.getElementById('results');
const expected = new Set(['state seed', 'WLAN snapshot', 'unknown resource denied', 'unsupported range denied',
    'IPv4 reply', 'IPv4 done', 'IPv6 reply', 'IPv6 done', 'DNS localhost', 'DNS done']);
function pass(name) {
    if (!expected.delete(name)) return;
    results.textContent += '\nPASS ' + name;
    if (!expected.size) {
        results.textContent += '\nWEBVIEW_FIXTURE_PASS';
        document.title = 'WEBVIEW_FIXTURE_PASS';
    }
}
function job(method, kind, parameters) {
    host.postMessage({m: method, a: [JSON.stringify({kind, ...parameters})]});
}
if (host) {
    if (typeof window.__wificlearHost?.languages === 'string') pass('state seed');
    host.addEventListener('message', ({data}) => {
        const value = data.data;
        if (data.event === 'onNativeData' && value.platform === 'windows' && Array.isArray(value.networks) &&
            typeof value.connection.connected === 'boolean' && expected.has('WLAN snapshot')) {
            pass('WLAN snapshot');
            job('startSuite', 'ports', {target: '127.0.0.1', ports: '100-200'});
        } else if (data.event === 'onSuiteFailed' && expected.has('unsupported range denied')) {
            pass('unsupported range denied');
            job('startSuite', 'ping', {target: '127.0.0.1', count: 1, size: 56});
        } else if (data.event === 'onSuiteEvent' && value.kind === 'ping') {
            if (value.type === 'row' && value.status === 'ok') pass(value.ip === '127.0.0.1' ? 'IPv4 reply' : 'IPv6 reply');
            if (value.type === 'done' && value.completed && expected.has('IPv4 done')) {
                pass('IPv4 done');
                setTimeout(() => job('startSuite', 'ping', {target: '::1', count: 1}), 600);
            } else if (value.type === 'done' && value.completed && expected.has('IPv6 done')) {
                pass('IPv6 done');
                setTimeout(() => job('runProfessional', 'dns', {target: 'localhost', dnsType: 'A'}), 600);
            }
        } else if (data.event === 'onProEvent' && value.kind === 'dns') {
            if (value.type === 'row' && value.records?.some(record => record.value === '127.0.0.1')) pass('DNS localhost');
            if (value.type === 'done' && value.completed) pass('DNS done');
        }
    });
    const absent = document.createElement('script');
    absent.src = 'not-bundled.js';
    absent.addEventListener('error', () => pass('unknown resource denied'));
    document.head.appendChild(absent);
    setTimeout(() => {
        if (expected.size) results.textContent += '\nMissing: ' + [...expected].join(', ');
    }, 15000);
}
